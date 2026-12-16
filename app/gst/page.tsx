// GST Desk — owner only (middleware + every /api/gst route checks the owner).
import GstDesk from "@/components/gst/GstDesk";

export const dynamic = "force-dynamic";
export const metadata = { title: "GST Desk — Second Brain Desk" };

export default function GstPage() {
  return <GstDesk />;
}
