import Link from "next/link";

// absolute: skips the root layout's "%s · MAx Safety" template, this title already names the product.
export const metadata = { title: { absolute: "Manutenção — MAx Safety" } };

export default function MaintenancePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <meta httpEquiv="refresh" content="30;url=/login" />
      <section className="max-w-lg rounded-2xl bg-white p-8 text-center shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">Manutenção em curso</h1>
        <p className="mt-3 text-slate-600">
          A plataforma está a ser reposta a partir de um backup. Volte a tentar dentro de alguns minutos.
        </p>
        <p lang="en" className="mt-4 text-sm text-slate-500">
          Maintenance in progress: the platform is being restored from a backup. Please try again in a few minutes.
        </p>
        <Link className="app-toolbar mt-6 inline-flex" href="/login">Voltar ao login / Back to login</Link>
      </section>
    </main>
  );
}
