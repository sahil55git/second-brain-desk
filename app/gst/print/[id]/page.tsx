// A4 print of one GST document (tax invoice, credit note, debit note).
import GstPrint from "@/components/gst/GstPrint";

export const dynamic = "force-dynamic";
export const metadata = { title: "GST document — print" };

export default function GstPrintPage({ params }: { params: { id: string } }) {
  return <GstPrint id={params.id} />;
}
