import { SettingsView } from "@/components/views/settings-view";

export default async function SettingsPage({ searchParams }: {
  searchParams: Promise<{ youtube?: string; youtubeAsset?: string }>;
}) {
  const { youtube, youtubeAsset } = await searchParams;
  return <SettingsView youtubeAuth={typeof youtube === "string" ? youtube : undefined}
    youtubeAsset={typeof youtubeAsset === "string" && /^[\w-]{1,64}$/.test(youtubeAsset) ? youtubeAsset : undefined} />;
}
