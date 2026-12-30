/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { createContext, memo, useContext, useMemo, type ReactNode } from "react";
import Markdown, {
  type Components,
  type ExtraProps,
  type Options,
  type UrlTransform,
} from "react-markdown";
import remarkGfm from "remark-gfm";

import { closeOpenMarkdown, splitMarkdownBlocks } from "./markdown-blocks";
import { MermaidDiagram } from "./MermaidDiagram";
import styles from "./MarkdownText.module.css";

/** One tilde is a range here, as in "3,900~7,400"; only two strike a text out. */
const MARKS: Options["remarkPlugins"] = [[remarkGfm, { singleTilde: false }]];

type HastNode = { type: string; value?: string; children?: HastNode[] };

function textOf(node: HastNode): string {
  return node.value ?? (node.children ?? []).map(textOf).join("");
}

/** The language and text of a fenced block. */
function fenceOf(node: ExtraProps["node"]) {
  const code = node?.children[0];
  if (code?.type !== "element" || code.tagName !== "code") return undefined;
  const classes = code.properties.className;
  const language = Array.isArray(classes)
    ? classes.map(String).find((name) => name.startsWith("language-"))
    : undefined;
  return {
    language: language?.slice("language-".length) ?? "",
    source: textOf(code).replace(/\n$/, ""),
    meta: (code.data as { meta?: string } | undefined)?.meta ?? "",
  };
}

/**
 * What a caller draws in its own way. Pass the same `components` and `fences` each time: others draw
 * anew, and what the user did in a drawn block is lost.
 */
export type MarkdownDrawing = {
  components?: Components;
  /**
   * By the language after ```, `meta` being what follows it on that line; `open` while more of the
   * block may still arrive.
   */
  fences?: Record<string, (source: string, open: boolean, meta: string) => ReactNode>;
  /** Transforms of the rendered tree of a complete block. */
  rehypePlugins?: Options["rehypePlugins"];
  urlTransform?: UrlTransform;
};

type MarkdownTextProps = {
  className?: string;
  text: string;
  /** dark = colors for dark containers, such as AntD's default black tooltip. */
  tone?: "dark" | "light";
  /**
   * compact = a description inside a card or tooltip (default); document = a full document such
   * as a skill package's SKILL.md, with body and headings each one size larger and square corners
   * aligned with the rest of the site's panels.
   */
  variant?: "compact" | "document";
  /**
   * The text is still arriving (a streamed answer): it renders by block and closes the open tail,
   * so each token reparses only the last block.
   */
  streaming?: boolean;
  /** Transforms of the rendered tree, such as marking a passage; complete text only. */
  rehypePlugins?: Options["rehypePlugins"];
  /**
   * For text nobody vouches for, such as a model's answer: only these images are loaded, the rest
   * show as their alt text or address, and a diagram that could fetch something stays source.
   */
  imageAllowed?: (src: string) => boolean;
  drawing?: MarkdownDrawing;
};

/** Ways a diagram's source can name something to fetch, spelled out or escaped. */
const MAY_FETCH = /img|image|url\s*\(|@import|https?:|\/\/|\\|#\w+;|%%\{|^\s*---/i;

/**
 * Whether more of the block may still arrive. In a context: the components stay the same when it
 * changes, so what they drew stays too.
 */
const Arriving = createContext(false);

/** A ```mermaid block drawn as a diagram, and what the caller draws; other code stays as it is. */
function componentsFor(
  imageAllowed: MarkdownTextProps["imageAllowed"],
  own?: Components,
  fences?: MarkdownDrawing["fences"],
): Components {
  return {
    ...(imageAllowed && {
      img: ({ src, alt, title }) =>
        typeof src === "string" && imageAllowed(src) ? (
          <img alt={alt} src={src} title={title} />
        ) : (
          <span>{alt || src}</span>
        ),
    }),
    ...own,
    pre: function Fence({ node, children, ...rest }) {
      const open = useContext(Arriving);
      const fence = fenceOf(node);
      const draw = fence && fences?.[fence.language];
      if (draw) return draw(fence.source, open, fence.meta);
      if (
        fence?.language === "mermaid" &&
        !open &&
        !(imageAllowed && MAY_FETCH.test(fence.source))
      ) {
        return <MermaidDiagram source={fence.source} />;
      }
      return <pre {...rest}>{children}</pre>;
    },
  };
}

/** A line that others refer to, from any block: a link's address or a footnote. */
const DEFINITION = /^ {0,3}\[[^\]]+\]:/m;

/**
 * One Markdown block. memo keeps stable blocks from reparsing while text streams in; the block
 * still arriving shows a diagram's source until it is complete.
 */
const MarkdownBlock = memo(function MarkdownBlock({
  text,
  open,
  components,
  drawing,
}: {
  text: string;
  open: boolean;
  components: Components;
  drawing?: MarkdownDrawing;
}) {
  return (
    <Arriving.Provider value={open}>
      <Markdown
        components={components}
        rehypePlugins={open ? undefined : drawing?.rehypePlugins}
        remarkPlugins={MARKS}
        urlTransform={drawing?.urlTransform}
      >
        {text}
      </Markdown>
    </Arriving.Provider>
  );
});

/**
 * The one Markdown renderer across the app (GFM, ```mermaid blocks drawn as diagrams), for
 * descriptions and streamed answers alike. Its styles are self-contained and do not
 * depend on agent-chat theme variables, so it works in cards, tooltips, detail overviews, and more.
 */
export const MarkdownText = memo(function MarkdownText({
  className,
  text,
  tone = "light",
  variant = "compact",
  streaming = false,
  rehypePlugins,
  imageAllowed,
  drawing,
}: MarkdownTextProps) {
  const { components: own, fences } = drawing ?? {};
  const components = useMemo(
    () => componentsFor(imageAllowed, own, fences),
    [imageAllowed, own, fences],
  );
  const drawn = fences !== undefined;
  const blocks = useMemo(() => {
    // Complete text is parsed whole, keeping what spans blocks (reference links, footnotes); without
    // those, what was drawn block by block stays as it is.
    if (!streaming && (!drawn || DEFINITION.test(text))) return null;
    const parts = splitMarkdownBlocks(text);
    if (parts.length === 0 || !streaming) return parts;
    return [...parts.slice(0, -1), closeOpenMarkdown(parts[parts.length - 1])];
  }, [text, streaming, drawn]);
  const classes = [
    styles.md,
    tone === "dark" ? styles.dark : "",
    variant === "document" ? styles.doc : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={classes}>
      {blocks === null ? (
        <Markdown
          components={components}
          rehypePlugins={rehypePlugins ?? drawing?.rehypePlugins}
          remarkPlugins={MARKS}
          urlTransform={drawing?.urlTransform}
        >
          {text}
        </Markdown>
      ) : (
        blocks.map((block, index) => (
          <MarkdownBlock
            components={components}
            drawing={drawing}
            key={index}
            text={block}
            open={streaming && index === blocks.length - 1}
          />
        ))
      )}
    </div>
  );
});
