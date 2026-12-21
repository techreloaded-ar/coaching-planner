import { notFound } from "next/navigation";
import { richiediPermesso } from "@/lib/dal";
import { clientePerId } from "@/lib/clienti";
import { proponiCodiceOfferta } from "@/lib/codice-offerta";
import OffertaForm from "../offerta-form";

interface NuovaOffertaPageProps {
  params: Promise<{ id: string }>;
}

export default async function NuovaOffertaPage({ params }: NuovaOffertaPageProps) {
  await richiediPermesso("GESTIRE_OFFERTE");

  const { id } = await params;
  const [cliente, codiceProposto] = await Promise.all([
    clientePerId(id),
    proponiCodiceOfferta(),
  ]);

  if (!cliente) {
    notFound();
  }

  return (
    <OffertaForm
      cliente={{
        id: cliente.id,
        ragioneSociale: cliente.ragioneSociale,
      }}
      codiceProposto={codiceProposto}
    />
  );
}
