import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Box, measureElement, Text, type DOMElement } from "ink";
import {
  CLAUDE_GLYPHS,
  getShimmerColor,
  getShimmerFrame,
  type ClaudeThemeTokens,
} from "../theme/claudeTheme.ts";
import type { SessionDisplayBlock } from "../../state/sessionProjection.ts";
import { TurnItem } from "./TurnItem.tsx";

export interface ScrollStats {
  readonly maxScroll: number;
  readonly clampedScroll: number;
  readonly contentHeight: number;
}

export const MessageStream = memo(function MessageStream({
  theme,
  cols,
  maxRows,
  threadId,
  blocks,
  scrollRows,
  expandedAll,
  focused,
  isRunning,
  runElapsedSec,
  tick,
  syncStatus,
  hasMoreHistory,
  loadingEarlier,
  onLoadEarlier,
  onScrollStatsChange,
}: {
  readonly theme: ClaudeThemeTokens;
  readonly cols: number;
  readonly maxRows: number;
  readonly threadId: string;
  readonly blocks: readonly SessionDisplayBlock[];
  readonly scrollRows: number;
  readonly expandedAll: boolean;
  readonly focused: boolean;
  readonly isRunning: boolean;
  readonly runElapsedSec: number;
  readonly tick: number;
  readonly syncStatus: string;
  readonly hasMoreHistory: boolean;
  readonly loadingEarlier: boolean;
  readonly onLoadEarlier?: () => void;
  readonly onScrollStatsChange?: (stats: ScrollStats) => void;
}) {
  const contentRef = useRef<DOMElement>(null);
  const [contentHeight, setContentHeight] = useState(0);
  const [renderedCount, setRenderedCount] = useState(() => Math.min(blocks.length, 30));
  const prevThreadIdRef = useRef(threadId);
  const prevBlockCountRef = useRef(blocks.length);
  const requestedLoadForCountRef = useRef(-1);

  // Reset window on thread switch; grow automatically when new turns stream in or earlier history prepends.
  useEffect(() => {
    if (prevThreadIdRef.current !== threadId) {
      prevThreadIdRef.current = threadId;
      prevBlockCountRef.current = blocks.length;
      requestedLoadForCountRef.current = -1;
      setRenderedCount(Math.min(blocks.length, 30));
      setContentHeight(0);
      return;
    }
    const prevLen = prevBlockCountRef.current;
    if (prevLen === 0 && blocks.length > 0) {
      setRenderedCount(Math.min(blocks.length, 30));
    } else if (blocks.length > prevLen && renderedCount >= prevLen) {
      setRenderedCount(blocks.length);
    } else if (blocks.length < renderedCount) {
      setRenderedCount(blocks.length);
    }
    prevBlockCountRef.current = blocks.length;
  }, [threadId, blocks.length, renderedCount]);

  const visibleBlocks = useMemo(() => {
    if (blocks.length === 0) return [];
    const count = Math.min(blocks.length, Math.max(1, renderedCount));
    return blocks.slice(Math.max(0, blocks.length - count));
  }, [blocks, renderedCount]);

  const maxScroll = Math.max(0, contentHeight - maxRows);
  const clampedScroll = Math.min(maxScroll, Math.max(0, scrollRows));
  const contentOffsetY = Math.max(0, maxScroll - clampedScroll);

  // Measure content wrapper (with padding inside it) so Ink 8 clientHeight matches maxRows accurately.
  useEffect(() => {
    const measured = contentRef.current ? measureElement(contentRef.current).height : 0;
    setContentHeight(measured);
    const nextMax = Math.max(0, measured - maxRows);
    const nextClamped = Math.min(nextMax, Math.max(0, scrollRows));
    onScrollStatsChange?.({
      maxScroll: nextMax,
      clampedScroll: nextClamped,
      contentHeight: measured,
    });
  }, [
    visibleBlocks,
    cols,
    expandedAll,
    isRunning,
    maxRows,
    loadingEarlier,
    hasMoreHistory,
    scrollRows,
    onScrollStatsChange,
  ]);

  // Progressive window expansion & server earlier-history pagination when user scrolls near top.
  useEffect(() => {
    if (scrollRows <= 0) return;
    const nearTop = clampedScroll >= Math.max(0, maxScroll - maxRows);
    if (!nearTop) return;
    if (renderedCount < blocks.length) {
      setRenderedCount((c) => Math.min(blocks.length, c + 30));
      return;
    }
    if (
      hasMoreHistory &&
      !loadingEarlier &&
      onLoadEarlier &&
      requestedLoadForCountRef.current !== blocks.length
    ) {
      requestedLoadForCountRef.current = blocks.length;
      onLoadEarlier();
    }
  }, [
    scrollRows,
    clampedScroll,
    maxScroll,
    maxRows,
    renderedCount,
    blocks.length,
    hasMoreHistory,
    loadingEarlier,
    onLoadEarlier,
  ]);

  const hasHiddenEarlier = renderedCount < blocks.length || hasMoreHistory;

  return (
    <Box
      flexDirection="column"
      height={maxRows}
      overflow="hidden"
      contentOffsetY={contentOffsetY}
    >
      <Box ref={contentRef} flexDirection="column" flexShrink={0} paddingX={1}>
        {blocks.length === 0 ? (
          <Box marginTop={1} flexDirection="column">
            <Text color={theme.secondaryText}>
              {syncStatus === "live"
                ? `${CLAUDE_GLYPHS.bullet} Ready. Type a prompt below, /model to switch provider, or /hub to return.`
                : `${getShimmerFrame(tick)} Loading thread transcript from T3 server…`}
            </Text>
          </Box>
        ) : (
          <>
            {loadingEarlier ? (
              <Text color={getShimmerColor(theme, tick)}>
                {`${getShimmerFrame(tick)} Loading earlier conversation…`}
              </Text>
            ) : hasHiddenEarlier ? (
              <Text color={focused ? theme.permission : theme.secondaryText}>
                {"↑ Scroll up for earlier messages"}
              </Text>
            ) : null}
            {visibleBlocks.map((block) => (
              <TurnItem
                key={block.id}
                block={block}
                theme={theme}
                cols={cols}
                expanded={expandedAll}
                tick={tick}
              />
            ))}
          </>
        )}

        {isRunning ? (
          <Box marginTop={1}>
            <Text color={getShimmerColor(theme, tick)}>
              {`${getShimmerFrame(tick)} Thinking…`}
            </Text>
            <Text color={theme.secondaryText}>
              {` (${runElapsedSec}s · esc to interrupt)`}
            </Text>
          </Box>
        ) : null}
      </Box>
    </Box>
  );
});
