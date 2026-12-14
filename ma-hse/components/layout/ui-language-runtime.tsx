"use client";

import { useEffect, useRef } from "react";

type TranslationResponse = {
  ok: boolean;
  data?: {
    locale: string;
    translations: Record<string, string>;
  };
};

// Everything posted here reaches an external translation provider, so only interface text may be
// collected. Skipped: code, table bodies (rows hold names, titles and descriptions), description-list
// values (dd), form contents (textarea, option), charts (svg) and timestamps (time). Mark any other
// region that shows people's data or user-entered text with data-no-translate. The interface labels
// in these regions already come translated from the dictionaries in lib/ui-language.ts.
const SKIP_SELECTOR = "[data-no-translate], script, style, noscript, code, pre, svg, tbody, dd, textarea, option, time";
const ATTRIBUTE_NAMES = ["placeholder", "title", "aria-label"] as const;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i;

function getCookie(name: string) {
  return document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

function shouldTranslateText(value: string) {
  const text = value.trim();
  if (text.length < 2 || text.length > 240) return false;
  if (!/\p{L}/u.test(text)) return false;
  if (/^[\d\s.,:/\\-]+$/.test(text)) return false;
  if (/^[A-Z0-9_-]{1,10}$/.test(text)) return false;
  if (text.includes("@") || /^https?:\/\//i.test(text)) return false;
  if (ISO_TIMESTAMP.test(text)) return false;
  return true;
}

function isSkipped(element: Element | null) {
  return !element || Boolean(element.closest(SKIP_SELECTOR));
}

// The attributes of a skipped element itself are interface text (a textarea placeholder, a chart
// aria-label), so only what sits inside a skipped region is left alone.
function isAttributeSkipped(element: Element) {
  return element.hasAttribute("data-no-translate") || isSkipped(element.parentElement);
}

function preserveOuterWhitespace(original: string, translated: string) {
  const prefix = original.match(/^\s*/)?.[0] ?? "";
  const suffix = original.match(/\s*$/)?.[0] ?? "";
  return `${prefix}${translated}${suffix}`;
}

export function UiLanguageRuntime({ locale }: { locale: string }) {
  const textOriginals = useRef(new WeakMap<Text, string>());
  const attributeOriginals = useRef(new WeakMap<Element, Partial<Record<(typeof ATTRIBUTE_NAMES)[number], string>>>());
  const cache = useRef(new Map<string, string>());
  const pending = useRef(false);

  useEffect(() => {
    document.documentElement.lang = locale;

    if (getCookie("ehs_locale") !== locale) {
      void fetch("/api/locale", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ locale }),
      });
    }
  }, [locale]);

  useEffect(() => {
    let disposed = false;
    let timer: number | undefined;
    // What changed since the last pass. The first pass covers the whole page; after that only
    // added or edited nodes are scanned, and an attribute change only rechecks that element.
    let fullScan = true;
    const dirtyRoots = new Set<Node>();
    const dirtyAttributes = new Set<Element>();
    type TextTarget = { node: Text; original: string };
    type AttributeTarget = { element: Element; attribute: (typeof ATTRIBUTE_NAMES)[number]; original: string };

    function collectText(node: Text, targets: TextTarget[]) {
      if (isSkipped(node.parentElement)) return;

      const current = node.nodeValue ?? "";
      const storedOriginal = textOriginals.current.get(node);
      const storedTranslation = storedOriginal ? cache.current.get(storedOriginal.trim()) : undefined;
      const original =
        storedOriginal && (current === storedOriginal || (storedTranslation && current === preserveOuterWhitespace(storedOriginal, storedTranslation)))
          ? storedOriginal
          : current;
      if (original !== storedOriginal) {
        textOriginals.current.set(node, original);
      }

      if (shouldTranslateText(original)) {
        targets.push({ node, original });
      }
    }

    function collectAttributes(element: Element, targets: AttributeTarget[]) {
      if (isAttributeSkipped(element)) return;

      for (const attribute of ATTRIBUTE_NAMES) {
        const value = element.getAttribute(attribute);
        if (!value) continue;

        const stored = attributeOriginals.current.get(element) ?? {};
        const storedOriginal = stored[attribute];
        const storedTranslation = storedOriginal ? cache.current.get(storedOriginal.trim()) : undefined;
        const original = storedOriginal && (value === storedOriginal || value === storedTranslation) ? storedOriginal : value;
        if (original !== storedOriginal) {
          attributeOriginals.current.set(element, { ...stored, [attribute]: original });
        }

        if (shouldTranslateText(original)) {
          targets.push({ element, attribute, original });
        }
      }
    }

    function collectSubtree(root: Node, textTargets: TextTarget[], attrTargets: AttributeTarget[]) {
      if (root.nodeType === Node.TEXT_NODE) {
        collectText(root as Text, textTargets);
        return;
      }
      if (!(root instanceof Element)) return;

      collectAttributes(root, attrTargets);
      if (isSkipped(root)) return;

      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        collectText(walker.currentNode as Text, textTargets);
      }
      for (const element of Array.from(root.querySelectorAll("*"))) {
        collectAttributes(element, attrTargets);
      }
    }

    function isInside(node: Node, roots: Set<Node>) {
      for (let parent = node.parentNode; parent; parent = parent.parentNode) {
        if (roots.has(parent)) return true;
      }
      return false;
    }

    async function translateCollected() {
      if (disposed || pending.current) return;
      pending.current = true;

      const roots = fullScan ? new Set<Node>([document.body]) : new Set(dirtyRoots);
      const attributeElements = fullScan ? [] : Array.from(dirtyAttributes);
      fullScan = false;
      dirtyRoots.clear();
      dirtyAttributes.clear();

      try {
        const textTargets: TextTarget[] = [];
        const attrTargets: AttributeTarget[] = [];

        for (const root of roots) {
          if (root.isConnected && !isInside(root, roots)) collectSubtree(root, textTargets, attrTargets);
        }
        for (const element of attributeElements) {
          if (element.isConnected && !roots.has(element) && !isInside(element, roots)) collectAttributes(element, attrTargets);
        }

        const missing = [...new Set([...textTargets, ...attrTargets].map((target) => target.original.trim()))].filter(
          (text) => !cache.current.has(text),
        );

        for (let index = 0; index < missing.length; index += 100) {
          const texts = missing.slice(index, index + 100);
          const response = await fetch("/api/ui/translations", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ texts }),
          });
          const json = (await response.json().catch(() => null)) as TranslationResponse | null;
          if (!response.ok || !json?.ok || !json.data?.translations) continue;

          for (const [source, translated] of Object.entries(json.data.translations)) {
            cache.current.set(source, translated);
          }
        }

        // Write only what differs: every write is itself a mutation, so rewriting an unchanged
        // value would keep the observer scheduling passes for as long as the page is open.
        for (const target of textTargets) {
          const translated = cache.current.get(target.original.trim());
          if (translated && target.node.nodeValue !== preserveOuterWhitespace(target.original, translated)) {
            target.node.nodeValue = preserveOuterWhitespace(target.original, translated);
          }
        }

        for (const target of attrTargets) {
          const translated = cache.current.get(target.original.trim());
          if (translated && target.element.getAttribute(target.attribute) !== translated) {
            target.element.setAttribute(target.attribute, translated);
          }
        }
      } finally {
        pending.current = false;
        // Changes that arrived while this pass was waiting for translations get their own pass.
        if (!disposed && (dirtyRoots.size > 0 || dirtyAttributes.size > 0)) scheduleTranslation();
      }
    }

    // Changes within 150 ms share one pass; a page that keeps changing still gets a pass every 150 ms.
    function scheduleTranslation() {
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void translateCollected();
      }, 150);
    }

    scheduleTranslation();
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "childList") {
          record.addedNodes.forEach((node) => dirtyRoots.add(node));
        } else if (record.type === "characterData") {
          dirtyRoots.add(record.target);
        } else if (record.target instanceof Element) {
          dirtyAttributes.add(record.target);
        }
      }
      if (!pending.current) scheduleTranslation();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...ATTRIBUTE_NAMES],
    });

    return () => {
      disposed = true;
      if (timer !== undefined) window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [locale]);

  return null;
}
