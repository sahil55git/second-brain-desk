import {FeatureGate} from "@/lib/useFeatures";
import ReviewDesk from "@/components/command/ReviewDesk";
import "@/components/command/owner.css";
import "./review.css";

export default function Page(){
 return <FeatureGate k="commandCentre"><ReviewDesk/></FeatureGate>;
}