import type { Metadata } from "next";

import { InfoLink, InfoPage, InfoSection, SupportEmail } from "@/components/site/info-page";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What March Fitness stores, who sees it and how to delete it.",
};

export default function PrivacyPage() {
  return (
    <InfoPage title="Privacy">
      <p className="leading-relaxed text-[#C3CBDA]">
        This covers the March Fit iPhone app and march.fit. Last updated December 23, 2026.
      </p>

      <InfoSection title="What we store">
        <ul>
          <li>Your name, username, email address, and a photo and location if you add them.</li>
          <li>
            Your workouts: type, date, time, distance, duration, notes, photos and videos, and the
            points they earned.
          </li>
          <li>Your comments, likes, forum posts, follows and feedback.</li>
          <li>
            Your age range, maximum heart rate and gender, if you give them. Some challenges use
            them for scoring.
          </li>
          <li>A device ID for notifications, if you turn them on.</li>
          <li>What you paid to join a challenge. We never see your card number.</li>
        </ul>
      </InfoSection>

      <InfoSection title="Apple Health">
        <p>
          Connecting Apple Health is optional. The app reads your workouts and your heart rate during
          them. It sends us each workout&apos;s type, date, start time, duration and distance, plus
          your average heart rate, which some challenges use to choose the activity type. We
          don&apos;t save the average. The app doesn&apos;t read workout routes or write to Health.
        </p>
        <p>We never use Apple Health data for advertising, and we never sell it.</p>
      </InfoSection>

      <InfoSection title="Strava">
        <p>
          If you connect Strava, we receive the activities you record there, including their name,
          photos, distance, speed, elevation, heart rate, and where they started and the route if Strava
          shares them. Only you can see your start point and route. Disconnect at any time in
          Settings.
        </p>
      </InfoSection>

      <InfoSection title="Who can see it">
        <p>
          People in your challenges can see your profile, workouts, comments, points and rank. In a
          public challenge, other people may see them too. Your email address is
          visible to the people running your challenge. Your age range and maximum heart rate
          aren&apos;t shown to anyone else.
        </p>
      </InfoSection>

      <InfoSection title="Companies that help us run it">
        <p>
          We use other companies for hosting, storing photos and videos, sending email and
          notifications, taking payments (Stripe), counting page visits, and finding errors. The
          website&apos;s error reports can include a recording of the page with its text and images
          hidden. They only get what they need to do that work. We don&apos;t sell your information
          or show ads.
        </p>
      </InfoSection>

      <InfoSection title="Deleting your account">
        <p>
          In the iPhone app, go to Settings → Delete account, or{" "}
          <InfoLink href="/support">ask us to do it</InfoLink>. This deletes your profile, workouts,
          photos, comments and posts, and removes you from every leaderboard. It can&apos;t be
          undone. Removing everything can take a few minutes, and copies in backups go when those backups expire.
        </p>
        <p>We keep:</p>
        <ul>
          <li>Payment records, without your name or email address.</li>
          <li>
            An empty &ldquo;Deleted member&rdquo; entry, so other people&apos;s replies and finished
            games still make sense.
          </li>
        </ul>
      </InfoSection>

      <InfoSection title="Children">
        <p>March Fitness isn&apos;t for children under 13.</p>
      </InfoSection>

      <InfoSection title="Questions">
        <p>
          Email <SupportEmail /> to ask what we have about you, correct it or delete it. If this page
          changes, we&apos;ll update the date at the top.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
