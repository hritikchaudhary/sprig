import { EditPlant } from "@/components/plant/EditPlant";

export const metadata = { title: "Edit plant" };
export default async function EditPlantDialogPage({ params }: { params: Promise<{ id: string }> }) {
  return <EditPlant id={(await params).id} dialog />;
}
