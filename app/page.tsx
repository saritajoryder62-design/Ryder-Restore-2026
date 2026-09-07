import { Hero } from "@/components/Hero";
import { Locations } from "@/components/Locations";
import { Ritual } from "@/components/Ritual";
import { About } from "@/components/About";
import { Themes } from "@/components/Themes";
import { Etiquette } from "@/components/Etiquette";
import { Expect } from "@/components/Expect";
import { Gallery } from "@/components/Gallery";
import { Faq } from "@/components/Faq";
import { CtaBand } from "@/components/CtaBand";

export default function Home() {
  return (
    <>
      <Hero />
      <Locations />
      <Ritual />
      <About />
      <Themes />
      <Expect />
      <Gallery />
      <Etiquette />
      <Faq />
      <CtaBand />
    </>
  );
}
