"use client";

import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { GoogleFontBrowser } from "@/components/views/google-font-browser";
import { NoonnuFontBrowser } from "@/components/views/noonnu-font-browser";
import type { RegisteredFont } from "@/lib/api";

export function FontCatalogBrowser(props: {
  fonts: RegisteredFont[];
  onImported: (font: RegisteredFont) => void;
  onApply?: (font: RegisteredFont) => void;
}) {
  const [imported, setImported] = useState<RegisteredFont[]>([]);
  const merged = { ...props, fonts: [...props.fonts.filter((font) => !imported.some((item) => item.id === font.id)), ...imported], onImported: (font: RegisteredFont) => {
    setImported((current) => [...current.filter((item) => item.id !== font.id), font]);
    props.onImported(font);
  } };
  return <Tabs defaultValue="google" className="font-catalog-browser">
    <TabsList className="font-catalog-tabs" aria-label="폰트 제공처">
      <TabsTrigger value="google">Google Fonts</TabsTrigger>
      <TabsTrigger value="noonnu">눈누</TabsTrigger>
    </TabsList>
    <TabsContent value="google"><GoogleFontBrowser {...merged} /></TabsContent>
    <TabsContent value="noonnu"><NoonnuFontBrowser {...merged} /></TabsContent>
  </Tabs>;
}
