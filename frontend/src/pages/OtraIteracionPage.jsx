import AppLayout from "../components/layout/AppLayout";

export default function OtraIteracionPage({ titulo }) {
  return (
    <AppLayout>
      <h1>{titulo}</h1>
      <p className="bajada">Esta funcionalidad pertenece a otra iteración.</p>
    </AppLayout>
  );
}
