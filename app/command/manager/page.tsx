import {FeatureGate} from "@/lib/useFeatures";
import Manager from "@/components/command/DailyManager";
import "@/components/command/owner.css";
import "../review/review.css";
import "./manager.css";

export default function Page(){
 return <FeatureGate k="commandCentre"><Manager/></FeatureGate>;
}