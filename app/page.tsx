import { getAllRecords, getEssayTask, getAllEssays } from "@/lib/db";
import { Dashboard } from "./dashboard";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [records, essays] = await Promise.all([getAllRecords(), getAllEssays()]);
  const essayTask = getEssayTask();
  return <Dashboard records={records} essayTask={essayTask} essays={essays} />;
}
