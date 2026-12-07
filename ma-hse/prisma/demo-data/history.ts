// Pure, deterministic generator for the demo plants' communication/action history.
// Dates are relative to `now`, so the demo always looks current.
import {
  ActionCategory,
  ActionPriority,
  ActionStatus,
  CommunicationStatus,
  CommunicationType,
} from "@prisma/client";
import { addDays, addMinutes, addMonths, differenceInCalendarDays, startOfDay, subMonths } from "date-fns";
import { createRandom, type DemoRandom } from "./random";
import { DEMO_WORKERS } from "./people";

export type DemoCommunication = {
  key: string;
  type: CommunicationType;
  status: CommunicationStatus;
  eventDatetime: Date;
  reportedAt: Date;
  description: string;
  workerIndex: number;
  validatedDaysAfter: number | null;
  withSewo: boolean;
};

export type DemoAction = {
  key: string;
  communicationKey: string;
  title: string;
  priority: ActionPriority;
  category: ActionCategory;
  dueDate: Date;
  status: ActionStatus;
  closedAt: Date | null;
};

export type DemoHistory = { communications: DemoCommunication[]; actions: DemoAction[] };

const DESCRIPTIONS: Record<"unsafe" | "nearMiss" | "injury", readonly string[]> = {
  unsafe: [
    "Oil spilled on the walkway next to press 2",
    "Operator without safety glasses at the deburring station",
    "Cutting machine guard removed during production",
    "Pallets stacked above the maximum height in the warehouse",
    "Fire extinguisher blocked by containers on line 3",
    "Forklift travelling above the permitted speed",
    "Loose electrical cable across the pedestrian walkway",
    "Portable ladder with a damaged step in use",
    "Emergency exit blocked by waiting material",
    "Work at height without a harness during roof maintenance",
    "Insufficient lighting in the mould warehouse aisle",
    "Mobile phone used while driving the forklift",
    "Metal waste accumulated next to the welding station",
    "Unsuitable protective gloves when handling chemicals",
    "Uneven floor in the loading and unloading area",
    "Emergency stop button without identification",
  ],
  nearMiss: [
    "Part fell from the overhead crane a few metres from an operator",
    "Forklift nearly collided with a pedestrian at the warehouse intersection",
    "Pallet slid off the top shelf during put-away",
    "Tool fell from the lifting platform without hitting anyone",
    "Operator slipped on oil but managed to grab the handrail",
    "Compressed air leak blew debris near the workstation",
  ],
  injury: [
    "Minor finger cut while handling sheet metal without gloves",
    "Ankle sprain while coming down the mezzanine stairs",
    "Particle thrown into the eye during deburring",
    "Hand bruise while closing the machine door",
    "Minor forearm burn next to the oven",
    "Lower back pain after manual lifting of a load",
    "Knee graze after a same-level fall",
    "Finger pinched in the assembly table",
  ],
};

const ACTION_TITLES = [
  "Clean the area and reinforce the cleaning plan",
  "Reinstall the machine guard and check the interlock",
  "Refresher training on protective equipment",
  "Review the walkway signage",
  "Replace the damaged equipment",
  "Update the workstation work instruction",
  "Clear and mark the area on the floor",
  "Carry out a 5S audit of the area",
  "Install a convex mirror at the intersection",
  "Review the workstation risk assessment",
] as const;

type Volume = { type: CommunicationType | "UNSAFE"; min: number; max: number; probability?: number };

const MONTHLY_VOLUME: readonly Volume[] = [
  { type: "UNSAFE", min: 18, max: 30 },
  { type: CommunicationType.NEAR_MISS, min: 4, max: 8 },
  { type: CommunicationType.FIRST_AID, min: 1, max: 3 },
  { type: CommunicationType.ACCIDENT, min: 1, max: 1, probability: 0.25 },
];

const SEWO_TYPES = new Set<CommunicationType>([
  CommunicationType.NEAR_MISS,
  CommunicationType.FIRST_AID,
  CommunicationType.ACCIDENT,
]);

function descriptionFor(random: DemoRandom, type: CommunicationType) {
  if (type === CommunicationType.NEAR_MISS) return random.pick(DESCRIPTIONS.nearMiss);
  if (type === CommunicationType.FIRST_AID || type === CommunicationType.ACCIDENT) return random.pick(DESCRIPTIONS.injury);
  return random.pick(DESCRIPTIONS.unsafe);
}

function statusFor(random: DemoRandom, ageDays: number): CommunicationStatus {
  if (ageDays > 21) return random.chance(0.8) ? CommunicationStatus.CLOSED : CommunicationStatus.VALID_OPEN;
  if (ageDays >= 7) return random.chance(0.5) ? CommunicationStatus.VALID_OPEN : CommunicationStatus.ONGOING;
  return random.chance(0.5) ? CommunicationStatus.SUBMITTED : CommunicationStatus.VALID_OPEN;
}

function priorityFor(random: DemoRandom, type: CommunicationType): ActionPriority {
  if (type === CommunicationType.ACCIDENT) return ActionPriority.HIGH;
  if (SEWO_TYPES.has(type)) return random.pick([ActionPriority.HIGH, ActionPriority.MEDIUM]);
  return random.pick([ActionPriority.LOW, ActionPriority.MEDIUM, ActionPriority.MEDIUM]);
}

export function buildDemoHistory(input: { plantCode: string; now: Date; months: number }): DemoHistory {
  const { plantCode, now, months } = input;
  const random = createRandom(`history:${plantCode}`);
  const communications: DemoCommunication[] = [];
  const actions: DemoAction[] = [];
  const start = subMonths(startOfDay(now), months);

  for (let month = 0; month < months; month += 1) {
    const windowStart = addMonths(start, month);
    const windowEnd = month === months - 1 ? now : addMonths(start, month + 1);
    const span = windowEnd.getTime() - windowStart.getTime();

    for (const volume of MONTHLY_VOLUME) {
      if (volume.probability !== undefined && !random.chance(volume.probability)) continue;
      const count = random.int(volume.min, volume.max);
      for (let n = 0; n < count; n += 1) {
        const type =
          volume.type === "UNSAFE"
            ? random.pick([CommunicationType.UNSAFE_ACT, CommunicationType.UNSAFE_CONDITION])
            : volume.type;
        const eventDatetime = new Date(windowStart.getTime() + Math.floor(random.next() * span));
        const reported = addMinutes(eventDatetime, random.int(5, 120));
        const reportedAt = reported > now ? now : reported;
        const ageDays = differenceInCalendarDays(now, eventDatetime);

        let status = statusFor(random, ageDays);
        let validatedDaysAfter: number | null = null;
        if (status !== CommunicationStatus.SUBMITTED) {
          validatedDaysAfter = random.int(1, 3);
          // Never validate in the future: too-recent events stay waiting for validation.
          if (addDays(eventDatetime, validatedDaysAfter) > now) {
            status = CommunicationStatus.SUBMITTED;
            validatedDaysAfter = null;
          }
        }

        const key = `${plantCode}:c:${communications.length}`;
        communications.push({
          key,
          type,
          status,
          eventDatetime,
          reportedAt,
          description: descriptionFor(random, type),
          workerIndex: random.int(0, DEMO_WORKERS.length - 1),
          validatedDaysAfter,
          withSewo: validatedDaysAfter !== null && SEWO_TYPES.has(type),
        });

        if (validatedDaysAfter === null) continue;
        const actionCount = random.int(1, 2);
        for (let a = 0; a < actionCount; a += 1) {
          const closed = status === CommunicationStatus.CLOSED;
          let dueDate = addDays(eventDatetime, random.int(15, 45));
          let closedAt: Date | null = null;
          let actionStatus: ActionStatus = ActionStatus.CLOSED;
          if (closed) {
            // CLOSED communications are > 21 days old, so this stays in the past.
            closedAt = addDays(eventDatetime, validatedDaysAfter + random.int(2, 18));
          } else {
            actionStatus =
              status === CommunicationStatus.ONGOING
                ? ActionStatus.ONGOING
                : random.pick([ActionStatus.OPEN, ActionStatus.ONGOING]);
            if (ageDays >= 2 && random.chance(0.15)) {
              // Overdue action, to show the "late actions" indicators.
              dueDate = addDays(eventDatetime, random.int(1, ageDays - 1));
            } else if (dueDate <= now) {
              dueDate = addDays(startOfDay(now), random.int(2, 30));
            }
          }
          actions.push({
            key: `${plantCode}:a:${actions.length}`,
            communicationKey: key,
            title: random.pick(ACTION_TITLES),
            priority: priorityFor(random, type),
            category: random.pick([
              ActionCategory.CORRECTIVE,
              ActionCategory.CORRECTIVE,
              ActionCategory.PREVENTIVE,
              ActionCategory.IMPROVEMENT,
            ]),
            dueDate,
            status: actionStatus,
            closedAt,
          });
        }
      }
    }
  }

  return { communications, actions };
}
