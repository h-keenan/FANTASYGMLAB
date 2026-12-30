import { DeskColumns } from "@/components/ui/DeskColumns";
import { HeroCard } from "@/components/ui/HeroCard";
import { PhotoRow, type PhotoRowPlayer } from "@/components/ui/PhotoRow";
import { Surface } from "@/components/ui/kit";
import { SectionTitle } from "@/components/ui/TitleKit";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { NEWS_COPY, type NewsFeedView, type NewsStoryPlayer, type NewsStoryView } from "@/lib/newsFeedView";
import { shortPlayerName } from "@/lib/playerNameDisplay";

/**
 * The News feed (twin of mobile/src/components/NewsFeed.tsx; logic in lib/newsFeedView.ts): one hero story for a player
 * on your roster, then photo rows grouped under Today and Yesterday. Headlines and summaries are shown in full, the
 * injury tag is amber, the quiet line under each story is source, time and who else reported it.
 */
function photoOf(player: NewsStoryPlayer): PhotoRowPlayer {
  return { playerId: player.id, name: player.name, position: player.position, team: player.team, tier: player.tier };
}

function Hero({ story }: { story: NewsStoryView }) {
  const player = story.players[0];
  const meta = [player.position, player.team].filter(Boolean).join(" · ");
  const body = (
    <>
      <p className="text-title font-bold" style={{ color: "var(--color-text-primary)" }}>{story.title}</p>
      {story.summary ? <p className="text-body" style={{ color: "var(--color-text-secondary)" }}>{story.summary}</p> : null}
      {story.impact ? <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{story.impact}</p> : null}
      {story.anchor ? <p className="text-caption" style={{ color: "var(--color-text-muted)" }}>{story.anchor}</p> : null}
    </>
  );
  return (
    <HeroCard
      testId="news-hero"
      kicker={story.onRoster ? NEWS_COPY.onRoster : undefined}
      title={shortPlayerName(player.name)}
      subtitle={meta || undefined}
      leading={<PlayerAvatarSlot player={{ id: player.id, name: player.name, position: player.position, team: player.team, tier: player.tier }} tier="sheet" eager />}
      tag={story.eventTag ?? undefined}
    >
      {story.link ? (
        <a href={story.link} target="_blank" rel="noopener noreferrer" className="flex flex-col gap-1">
          {body}
        </a>
      ) : (
        <div className="flex flex-col gap-1">{body}</div>
      )}
    </HeroCard>
  );
}

export function NewsFeed({ view }: { view: NewsFeedView }) {
  // From 1440 the feed reads in two balanced columns: whole date sections, split where about half the stories have passed (DOM order kept).
  const total = view.sections.reduce((n, section) => n + section.stories.length, 0);
  let seen = 0;
  let cut = view.sections.length;
  for (let i = 0; i < view.sections.length; i += 1) {
    if (seen >= total / 2) {
      cut = i;
      break;
    }
    seen += view.sections[i].stories.length;
  }
  const left = view.sections.slice(0, Math.max(cut, 1));
  const right = view.sections.slice(Math.max(cut, 1));
  const renderSections = (list: typeof view.sections) =>
    list.map((section) => (
        <section key={section.label} className="flex flex-col gap-2" data-testid="news-section">
          <SectionTitle>{section.label}</SectionTitle>
          <Surface padding="none" className="enter-list px-3" testId="news-section-surface">
            {section.stories.map((story, index) => {
              // An injury is the row's trailing chip (like the roster's status chip); other tags stay above the headline.
              const injury = story.eventTag?.tone === "caution" ? story.eventTag : null;
              const tags = [...story.tags.filter((tag) => tag !== injury), ...(story.onRoster ? [{ label: NEWS_COPY.onRoster, tone: "accent" as const }] : [])];
              return (
                <PhotoRow
                  key={story.key}
                  testId="news-story"
                  title={story.title}
                  sub={story.summary}
                  subSecondary={story.anchor || null}
                  tags={tags}
                  trailingTag={injury ?? undefined}
                  photo={story.players[0] ? photoOf(story.players[0]) : undefined}
                  extraPhoto={story.players[1] ? photoOf(story.players[1]) : undefined}
                  href={story.link ?? undefined}
                  external
                  last={index === section.stories.length - 1}
                />
              );
            })}
          </Surface>
        </section>
    ));
  return (
    <div className="flex flex-col gap-6" data-testid="news-feed">
      <DeskColumns
        sideSize="half"
        main={
          <>
            {view.hero ? <Hero story={view.hero} /> : null}
            {renderSections(left)}
          </>
        }
        side={renderSections(right)}
      />
    </div>
  );
}
