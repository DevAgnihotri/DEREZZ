import { Outlet } from "react-router-dom";

import { LiveFrame } from "@/components/review/live-frame";

export default function ReviewLayout() {
  return (
    <LiveFrame>
      <Outlet />
    </LiveFrame>
  );
}
