"use client";

import { EllipsisVertical } from "lucide-react";

type Props = {
  onClick: (e: React.MouseEvent) => void;
};

const RoomMenuButton = ({ onClick }: Props) => {
  return (
    <button
      type="button"
      aria-label="ルーム操作"
      className="card-menu"
      title="ルームを削除"
      onClick={onClick}
    >
      <EllipsisVertical size={18} aria-hidden="true" />
    </button>
  );
};

export default RoomMenuButton;
