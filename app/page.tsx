import { getAllRecords, getEssayTask } from "@/lib/db";
import { Dashboard } from "./dashboard";

export const dynamic = "force-dynamic";

export default async function Home() {
  const records = await getAllRecords();
  const essayTask = getEssayTask();
  return <Dashboard records={records} essayTask={essayTask} />;
}
