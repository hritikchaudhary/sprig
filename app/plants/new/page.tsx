import { AppShell } from "@/components/AppShell";
import { NewPlant } from "@/components/plant/NewPlant";

export const metadata = { title: "Add a plant" };
export default function NewPlantPage() {
  return (
    <AppShell activeTab="garden" title="Add a plant">
      <NewPlant />
    </AppShell>
  );
}
