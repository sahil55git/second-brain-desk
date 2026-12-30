import {vi} from "vitest";
vi.mock("../native",()=>({MahadevPrinter:{printJob:vi.fn()},toBase64:()=>"test",isNative:()=>true}));
import { describe, expect, it } from "vitest";
import { SlipPrintError, explainSlipError, guessPaper, isLabelPrinterName, slipCandidates, slipId } from "../slipPrinter";

describe("slip printer choice", () => {
  it("knows 2-inch and 3-inch printers by name", () => {
    expect(guessPaper("MPT-III_34AB")).toBe(80);
    expect(guessPaper("MPT-II")).toBe(58);
    expect(guessPaper("POSIFLOW 80B")).toBe(80);
    expect(guessPaper("BT-58 printer")).toBe(58);
    expect(guessPaper("Printer001")).toBe(80);
  });
  it("never picks a label printer for slips", () => {
    expect(isLabelPrinterName("Helett H30C")).toBe(true);
    expect(isLabelPrinterName("Seznik DD72")).toBe(true);
    expect(isLabelPrinterName("DD72_1A2B")).toBe(true);
    expect(isLabelPrinterName("MPT-III_34AB")).toBe(false);
    const list = slipCandidates([
      { id: "nbt:AA", name: "Helett H30C", kind: "bluetooth", printer: true },
      { id: "nbt:BB", name: "iScale BT-0203", kind: "bluetooth", printer: false },
      { id: "nbt:CC", name: "MPT-III_34AB", kind: "bluetooth", printer: true },
      { id: "nusb:1:2", name: "USB printer", kind: "usb", printer: true },
    ]);
    // a USB cable printer is a normal choice now (best first: printers, then other devices)
    expect(list.map((p) => p.id)).toEqual(["nbt:CC", "nusb:1:2", "nbt:BB"]);
  });
});

describe("messages", () => {
  it("says what to do for each failure", () => {
    expect(explainSlipError(new SlipPrintError("BT_OFF", "x")).fix).toBe("bt-on");
    expect(explainSlipError(new SlipPrintError("PAPER_OUT", "x")).en).toMatch(/paper/i);
    expect(explainSlipError({ code: "NOT_PAIRED" }).fix).toBe("pair");
    expect(explainSlipError({ code: "USB_UNPLUGGED" }).en).toMatch(/USB/);
    expect(explainSlipError({ code: "USB_DENIED" }).en).toMatch(/allow/i);
    expect(explainSlipError(new Error("socket closed")).en).toMatch(/not answering/i);
  });
  it("the same slip keeps the same id (a retry replaces it)", () => {
    const d = { title: "RECEIPT", no: "12", when: "now", rows: [{ name: "a" }] };
    expect(slipId(d)).toBe(slipId({ ...d }));
    expect(slipId(d)).not.toBe(slipId({ ...d, no: "13" }));
  });
});

it("shares concurrent sends of one receipt but allows deliberate later reprints",async()=>{
 const {printSlip}=await import("../slipPrinter");
 const {MahadevPrinter}=await import("../native");
 const print=vi.spyOn(MahadevPrinter,"printJob").mockResolvedValue({sent:1,confirmed:true,ms:1});
 const send=()=>printSlip({title:"BILL",no:"14",rows:[]},{name:"Sample"},{name:"Test",id:"nbt:test",paper:58,cut:false,kannada:false});
 try{
 await Promise.all([send(),send()]);
 expect(print).toHaveBeenCalledTimes(1);
 await send();expect(print).toHaveBeenCalledTimes(2);
 }finally{print.mockRestore()}
});

it("simulates a scale reading, paper failure and next queued receipt without automatic reprints", async()=>{
 const {parseWeightLine}=await import("../scaleAscii");
 const {printSlip}=await import("../slipPrinter");
 const {MahadevPrinter}=await import("../native");
 const kg=parseWeightLine("+ 012.345 kg")?.weightKg;
 expect(kg).toBe(12.345);
 const print=vi.spyOn(MahadevPrinter,"printJob").mockRejectedValueOnce(new Error("PAPER_OUT")).mockResolvedValue({sent:1,confirmed:true,ms:1});
 const send=(no:string)=>printSlip({title:"BILL",no,rows:[{name:kg+" kg"}]},{name:"Sample"},{name:"Test",id:"nbt:test",paper:58,cut:false,kannada:false});
 try{
 const jobs=await Promise.allSettled([send("11"),send("12")]);
 expect(jobs.map(j=>j.status)).toEqual(["rejected","fulfilled"]);
 expect(print).toHaveBeenCalledTimes(2);
 }finally{print.mockRestore()}
});
