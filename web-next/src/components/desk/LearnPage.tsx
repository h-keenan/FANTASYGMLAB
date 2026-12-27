"use client";

import Link from "next/link";

import { learnItems } from "@/lib/beginnerDesk";

import "./desk.css";

/** Learn (Beginner Desk tab): the beginner glossary in one place, plus the guides we already have. Nothing new is written here. */
export function LearnPage() {
  const items = learnItems();
  return (
    <main className="desk" data-testid="learn" aria-labelledby="learn-title">
      <header className="desk-head">
        <h1 id="learn-title" className="desk-title">
          Learn
        </h1>
      </header>
      <section aria-label="Words you will see">
        <h2 className="desk-section-title">Words you will see</h2>
        <div className="desk-list">
          {items.map((item) => (
            <div key={item.key} id={item.key} className="desk-row" style={{ alignItems: "flex-start" }}>
              <span className="desk-row-main">
                <span className="desk-row-title">{item.title}</span>
                <span className="desk-learn-body">{item.body}</span>
              </span>
            </div>
          ))}
        </div>
      </section>
      <section aria-label="Guides">
        <h2 className="desk-section-title">Guides</h2>
        <div className="desk-list">
          <Link className="desk-row" href="/start-your-first-league">
            <span className="desk-row-main">
              <span className="desk-row-title">Start your first league</span>
              <span className="desk-row-sub">A step-by-step guide</span>
            </span>
          </Link>
          <Link className="desk-row" href="/methodology">
            <span className="desk-row-main">
              <span className="desk-row-title">How we evaluate players</span>
              <span className="desk-row-sub">Where our numbers come from</span>
            </span>
          </Link>
        </div>
      </section>
    </main>
  );
}
