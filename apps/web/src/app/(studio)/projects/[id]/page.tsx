import { ProjectStudio } from "@/features/director/studio";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProjectStudio key={id} id={id} />;
}
