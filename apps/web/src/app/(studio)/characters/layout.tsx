"use client";

import type { ReactNode } from "react";
import { useParams, useRouter } from "next/navigation";

import { CharacterLibrary } from "@/components/views/character-library";

export default function CharactersLayout({ children }: { children: ReactNode }) {
  const params = useParams<{ id?: string }>();
  const router = useRouter();

  return <>
    <CharacterLibrary
      selectedCharacterId={params.id}
      onOpenCharacter={(characterId) => (params.id ? router.replace : router.push)(`/characters/${encodeURIComponent(characterId)}`, { scroll: false })}
      onCloseCharacter={() => router.replace("/characters", { scroll: false })}
    />
    {children}
  </>;
}
