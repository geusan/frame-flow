import { YouTubeWorkspace } from "@/features/youtube/workspace";

export default async function YouTubePage({ searchParams }: {
  searchParams: Promise<{ asset?: string }>;
}) {
  const { asset } = await searchParams;
  return <YouTubeWorkspace initialAsset={typeof asset === "string" && /^[\w-]{1,64}$/.test(asset) ? asset : undefined} />;
}
