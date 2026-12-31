"use client";

import { useParams } from "next/navigation";

import { FriendAddPage } from "@/components/friends/FriendAddPage";

export default function FriendAddRoute() {
  const params = useParams<{ token: string }>();
  return <FriendAddPage token={decodeURIComponent(params.token)} />;
}
