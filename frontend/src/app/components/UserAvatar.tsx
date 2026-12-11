import { UserRound } from "lucide-react";

export default function UserAvatar({
  name,
  small = false,
}: {
  name?: string | null;
  small?: boolean;
}) {
  return (
    <span
      className={`user-avatar ${small ? "user-avatar--small" : ""}`}
      aria-hidden="true"
    >
      {name?.trim() ? (
        Array.from(name.trim())[0]
      ) : (
        <UserRound size={small ? 20 : 26} />
      )}
    </span>
  );
}
