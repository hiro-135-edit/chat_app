// src/app/page.tsx
import type { Room } from "@/types/room";
import "./globals.css";
import "@mantine/core/styles.css";
import RoomsList from "./components/RoomsList";
import CommunityBanner from "./components/CommunityBanner";
import { cookies } from "next/headers";

const fetchRooms = async (): Promise<Room[]> => {
  const res = await fetch(`${process.env.NEXTAUTH_URL}/api/bff/rooms`, {
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      cookie: (await cookies()).toString(),
    },
  });

  if (!res.ok) {
    return [];
  }

  return res.json();
};

const Home = async () => {
  const rooms = await fetchRooms();

  return (
    <main id="main-content" className="home-page">
      <CommunityBanner />
      <div className="rooms-content">
        <RoomsList rooms={rooms} />
      </div>
    </main>
  );
};

export default Home;
