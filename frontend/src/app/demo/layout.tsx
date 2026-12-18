import { Outlet } from "react-router-dom";
import { DemoProvider } from "@/components/demo/demo-state";
import { DemoFrame } from "@/components/demo/frame";
export default function DemoLayout() { return <DemoProvider><DemoFrame><Outlet /></DemoFrame></DemoProvider>; }
