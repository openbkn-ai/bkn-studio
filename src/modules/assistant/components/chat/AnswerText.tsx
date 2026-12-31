/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useMemo,
  useState,
  type ComponentProps,
  type CSSProperties,
} from "react";
import { useTranslation } from "react-i18next";
import { defaultUrlTransform, type ExtraProps } from "react-markdown";
import { Link } from "react-router-dom";

import { useResolvedTheme } from "@/app/theme/theme-context";
import { MarkdownText, type MarkdownDrawing } from "@/framework/ui/common/MarkdownText";
import {
  breakLines,
  drawNumbers,
  keepWhole,
  linkThings,
  parseChart,
  parseFindings,
  parseGraph,
  parseOptions,
  type ChartData,
} from "@/modules/assistant/lib/answer-blocks";
import { isPageLink, openPageLink, usePageLink } from "@/modules/assistant/lib/page-link";
import { isPlatformPath } from "@/modules/assistant/lib/platform-path";
import type { Citation, Thing } from "@/modules/assistant/types/assistant";
import { Action, Findings, Options, OwnAnswer, Tabs } from "@/shared/assistant/kit";
import { CHART_COLORS } from "@/shared/charts/chart-style";

import styles from "./answer.module.css";
import { Chart } from "./Chart";

/** Large, and most answers have none. */
const Graph = lazy(() => import("./Graph"));

const SOURCE = "source:";

/** What a click in an answer says; without it the answer is an old one and its choices are off. */
const Reply = createContext<((text: string) => void) | undefined>(undefined);
/** The network an answer is mostly about. */
const Network = createContext<string | undefined>(undefined);
const OpenSource = createContext<(index: number) => void>(() => {});

function PageLink({ href, children }: ComponentProps<"a"> & { href: string }) {
  const path = usePageLink(href);
  if (!path) return <>{children}</>;
  return (
    <Link
      className={styles.thing}
      onClick={(event) => {
        // A new tab or window is the browser's to open.
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        openPageLink(href);
      }}
      to={path}
    >
      {children}
    </Link>
  );
}

function AnswerLink({ href, children }: ComponentProps<"a"> & ExtraProps) {
  const openSource = useContext(OpenSource);
  if (href?.startsWith(SOURCE)) {
    return (
      <button
        className={styles.number}
        onClick={() => openSource(Number(href.slice(SOURCE.length)))}
        type="button"
      >
        {children}
      </button>
    );
  }
  if (isPageLink(href)) return <PageLink href={href}>{children}</PageLink>;
  if (isPlatformPath(href)) return <Link to={href}>{children}</Link>;
  return (
    <a href={href} rel="noopener noreferrer" target="_blank">
      {children}
    </a>
  );
}

/** Scrolls sideways when its columns need more room than the panel has. */
function Table(props: ComponentProps<"table"> & ExtraProps) {
  // The node it was made from is no attribute of a table.
  const given = { ...props, node: undefined };
  const [bar] = CHART_COLORS[useResolvedTheme()];
  return (
    <div className={styles.table} style={{ "--bar": bar } as CSSProperties}>
      <table {...given} />
    </div>
  );
}

/** A paragraph of nothing but one page is the way on, not a word in a sentence. */
function Paragraph({ node, children }: ComponentProps<"p"> & ExtraProps) {
  const [only, ...rest] = node?.children ?? [];
  const alone =
    !rest.length &&
    only?.type === "element" &&
    only.tagName === "a" &&
    isPageLink(String(only.properties.href));
  return <p className={alone ? styles.way : undefined}>{children}</p>;
}

function ChartBlock({ data }: { data: ChartData }) {
  // The text around it streams on: the same figures are not drawn again.
  const key = JSON.stringify(data);
  const same = useMemo(() => JSON.parse(key) as ChartData, [key]);
  return <Chart data={same} />;
}

function GraphBlock({ source }: { source: string }) {
  const networkId = useContext(Network);
  const edges = useMemo(() => parseGraph(source), [source]);
  if (!edges.length) return <Source source={source} />;
  return (
    <Suspense fallback={<Arriving />}>
      <Graph edges={edges} networkId={networkId} />
    </Suspense>
  );
}

function FindingsBlock({ source }: { source: string }) {
  const { t } = useTranslation();
  const label = (level: string) => t(`globalAssistant.answer.levels.${level}`);
  return (
    <Findings
      items={parseFindings(source)}
      labels={{ bad: label("bad"), warn: label("warn"), good: label("good"), info: label("info") }}
    />
  );
}

type Answer = { chosen: string[]; own: string };
const NO_ANSWER: Answer = { chosen: [], own: "" };

/** What the assistant asks: one question, or several in tabs that are answered together. */
function OptionsBlock({ source, several }: { source: string; several: boolean }) {
  const { t } = useTranslation();
  const reply = useContext(Reply);
  const questions = parseOptions(source, several);
  const [answers, setAnswers] = useState<Record<number, Answer>>({});
  const [at, setAt] = useState(0);
  const alone = questions.length === 1;
  const asked = questions[at];
  const answer = answers[at] ?? NO_ANSWER;
  const set = (next: Partial<Answer>) => setAnswers({ ...answers, [at]: { ...answer, ...next } });

  const said = questions.map(({ items }, index) => {
    const { chosen, own } = answers[index] ?? NO_ANSWER;
    return [...items.map(({ text }) => text).filter((text) => chosen.includes(text)), own.trim()]
      .filter(Boolean)
      .join(t("globalAssistant.answer.and"));
  });
  // The first without an answer, those after this one before those it passed.
  const next = [...said.keys()]
    .map((step) => (at + step) % said.length)
    .find((index) => index !== at && !said[index]);
  const go = () => {
    if (!said[at]) return;
    if (next !== undefined) setAt(next);
    else if (alone) reply?.(said[0]);
    else reply?.(questions.map(({ name }, index) => `${name}: ${said[index]}`).join("\n"));
  };
  const pick = (text: string) => {
    const { chosen } = answer;
    if (asked.several) {
      set({
        chosen: chosen.includes(text) ? chosen.filter((one) => one !== text) : [...chosen, text],
      });
      return;
    }
    set({ chosen: [text], own: "" });
    if (alone) reply?.(text);
    else if (next !== undefined) setAt(next);
  };

  const choices = (
    <Options
      chosen={answer.chosen}
      disabled={!reply}
      items={asked.items}
      onPick={pick}
      several={asked.several}
    >
      {reply ? (
        <OwnAnswer
          label={t("globalAssistant.answer.own")}
          onChange={(own) => set(asked.several ? { own } : { chosen: [], own })}
          onEnter={go}
          send={alone && !asked.several ? t("globalAssistant.chat.send") : undefined}
          value={answer.own}
        />
      ) : null}
      {reply && !(alone && !asked.several) ? (
        <div className={styles.choose}>
          <Action disabled={!said[at]} onClick={go} primary>
            {t(next === undefined ? "globalAssistant.answer.choose" : "globalAssistant.next")}
          </Action>
        </div>
      ) : null}
    </Options>
  );
  if (alone) return choices;
  return (
    <Tabs
      items={questions.map(({ name }, index) => ({
        key: String(index),
        title: name,
        mark: said[index] ? "done" : undefined,
      }))}
      onChange={(key) => setAt(Number(key))}
      value={String(at)}
    >
      {asked.text ? <p>{asked.text}</p> : null}
      {choices}
    </Tabs>
  );
}

/** The lines of a block that are complete: the last one may still be arriving. */
const arrived = (source: string, open: boolean) =>
  open ? source.slice(0, source.lastIndexOf("\n") + 1) : source;

const Arriving = () => <div className={styles.arriving} />;
const Source = ({ source }: { source: string }) => <pre>{source}</pre>;

const DRAWING: MarkdownDrawing = {
  components: { a: AnswerLink, p: Paragraph, table: Table },
  fences: {
    chart: (source, open, meta) => {
      const data = parseChart(arrived(source, open), meta);
      if (data) return <ChartBlock data={data} />;
      return open ? <Arriving /> : <Source source={source} />;
    },
    // Whole or not at all: every further line would move all that is drawn.
    graph: (source, open) => (open ? <Arriving /> : <GraphBlock source={source} />),
    findings: (source, open) =>
      open || parseFindings(source).length ? (
        <FindingsBlock source={source} />
      ) : (
        <Source source={source} />
      ),
    // Not asked for, but models write it.
    table: (source) => (source.trim() ? <MarkdownText text={source} /> : null),
    options: (source, _, meta) => <OptionsBlock several={meta === "multiple"} source={source} />,
  },
  rehypePlugins: [breakLines, keepWhole, drawNumbers],
  urlTransform: (url) =>
    url.startsWith("page:") || url.startsWith(SOURCE) ? url : defaultUrlTransform(url),
};

/** `things` as JSON: the same object for the same names, or every answer would be drawn anew. */
const drawingFor = (things: string): MarkdownDrawing => ({
  ...DRAWING,
  rehypePlugins: [...(DRAWING.rehypePlugins ?? []), linkThings(JSON.parse(things) as Thing[])],
});
const NOTHING: Thing[] = [];

/** The block ids of the passages an answer rests on become the numbers of its sources. */
function numbered(text: string, citations: Citation[]) {
  return citations.reduce(
    (result, { block_id, index }) =>
      result
        .split(new RegExp(`[\\[【(（]?${block_id.replace(/[^\w-]/g, "\\$&")}[\\]】)）]?`))
        .join(`[${index}](${SOURCE}${index})`),
    text,
  );
}

/** The passages an answer rests on, each to unfold. */
export function Sources({ citations, open }: { citations: Citation[]; open?: number }) {
  const { t } = useTranslation();
  return (
    <section className={styles.sources}>
      <h5>{t("globalAssistant.answer.sources")}</h5>
      {citations.map((source) => (
        <details key={source.index} open={source.index === open}>
          <summary>
            <i>{source.index}</i>
            <span>{source.document_name}</span>
            <em>
              {source.page_no
                ? t("globalAssistant.answer.page", { page: source.page_no })
                : source.section_path}
            </em>
          </summary>
          <blockquote>{source.excerpt}</blockquote>
        </details>
      ))}
    </section>
  );
}

/** What the assistant says, with the tables, charts and links it is made of. */
export function AnswerText({
  text,
  citations = [],
  things = NOTHING,
  networkId,
  streaming,
  reply,
}: {
  text: string;
  citations?: Citation[];
  /** What its names may stand for. */
  things?: Thing[];
  networkId?: string;
  streaming?: boolean;
  reply?: (text: string) => void;
}) {
  const [source, setSource] = useState({ index: 0, round: 0 });
  const known = JSON.stringify(things);
  const drawing = useMemo(() => drawingFor(known), [known]);
  const used = citations.filter(({ block_id }) => block_id && text.includes(block_id));
  return (
    <Network.Provider value={networkId}>
      <Reply.Provider value={reply}>
        <OpenSource.Provider
          value={(index) => setSource(({ round }) => ({ index, round: round + 1 }))}
        >
          <MarkdownText
            className={styles.text}
            drawing={drawing}
            imageAllowed={isPlatformPath}
            streaming={streaming}
            text={numbered(text, used)}
          />
          {used.length ? (
            // Mounted again for each number pressed, which opens that source and no other.
            <Sources citations={used} key={source.round} open={source.index} />
          ) : null}
        </OpenSource.Provider>
      </Reply.Provider>
    </Network.Provider>
  );
}
