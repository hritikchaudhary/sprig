import { getPlant } from "@/lib/queries";
import { EditPlant } from "@/components/plant/EditPlant";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const row = await getPlant((await params).id);
  return { title: row ? "Edit plant" : "Page not found" };
}

export default async function EditPlantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditPlant id={id} />;
}
