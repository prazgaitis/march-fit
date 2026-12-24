import type { Metadata } from "next";

import { InfoLink, InfoPage, InfoSection, SupportEmail } from "@/components/site/info-page";

export const metadata: Metadata = {
  title: "Support",
  description: "Get help with March Fitness.",
};

export default function SupportPage() {
  return (
    <InfoPage title="Support">
      <InfoSection title="Contact us">
        <p>
          Email <SupportEmail />. If it&apos;s about a workout or your points, include the challenge
          name and the date.
        </p>
        <p>
          In the iPhone app you can also use Settings → Send feedback, which goes to the people
          running your challenge.
        </p>
      </InfoSection>

      <InfoSection title="Workouts aren't showing up">
        <ul>
          <li>
            Apple Health: open Settings in the app and tap Sync now. If nothing is found, check that
            March Fit can read workouts under Health → Sharing → Apps.
          </li>
          <li>Strava: open Settings, disconnect Strava and connect it again.</li>
          <li>Only workouts from the challenge&apos;s own dates count.</li>
        </ul>
      </InfoSection>

      <InfoSection title="Report or block someone">
        <p>
          Open the menu on a comment, a forum post or a person&apos;s profile and choose Report. The
          people running the challenge see it. To report a workout, open it and choose Flag for
          review.
        </p>
        <p>
          Block hides your posts and comments from each other. They aren&apos;t told. Points and
          ranks still show on the leaderboard. You can unblock people in Settings → Blocked people.
        </p>
      </InfoSection>

      <InfoSection title="Delete your account">
        <p>
          In the iPhone app, go to Settings → Delete account. No iPhone? Email <SupportEmail /> from
          the address on your account and we&apos;ll delete it for you.
        </p>
        <p>
          <InfoLink href="/privacy">Privacy</InfoLink> lists what is deleted and what is kept.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
