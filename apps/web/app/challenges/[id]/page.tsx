import { JoinPage } from "@/components/join/join-page";

interface ChallengePageProps {
  params: Promise<{ id: string }>;
}

export default async function ChallengePage({ params }: ChallengePageProps) {
  const { id } = await params;
  return <JoinPage challengeId={id} returnPath={`/challenges/${id}`} />;
}
