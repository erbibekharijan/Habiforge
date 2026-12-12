import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  Layers,
  Box,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Undo2,
  Wrench,
  X,
} from 'lucide-react';
import {
  AssistantAction,
  buildAssistantContext,
  buildLocalMetricsNarrative,
  executeAssistantActions,
  ExecutionSummary,
  parseLocalFallbackActions,
} from '@/src/engine/assistantCommandExecutor';
import { useHabitatStore } from '@/src/store/useHabitatStore';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  naturalLanguageMetrics?: string;
  recommendations?: string[];
  execution?: ExecutionSummary;
  isFallback?: boolean;
}

const QUICK_PROMPTS = [
  'Boost score',
  'What are conflicts?',
  'Fix all conflicts',
  'Add module + zones',
];

export const HabitatAiAssistant: React.FC = () => {
  const {
    design,
    score,
    activeTab,
    past,
    setActiveTab,
    setViewportMode,
    selectZone,
    selectModule,
    undo,
    showToast,
  } = useHabitatStore();

  const [open, setOpen] = useState(false);
  const [showConflicts, setShowConflicts] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [providerBadge, setProviderBadge] = useState<string>('Nemotron 3.5 VL');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const localBrief = useMemo(
    () => buildLocalMetricsNarrative(design, score),
    [design, score]
  );

  // Close on Escape or outside click
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  // Auto-scroll chat to bottom
  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, loading, open]);

  // Check available AI provider status when opened
  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch('/api/ai-status')
      .then((r) => r.json())
      .then((data: { hasNvidia?: boolean; nvidiaModel?: string; hasGemini?: boolean; hasGroq?: boolean }) => {
        if (!active) return;
        if (data.hasNvidia) {
          setProviderBadge('Nemotron 3.5 VL');
        } else if (data.hasGemini) {
          setProviderBadge('Gemini AI');
        } else if (data.hasGroq) {
          setProviderBadge('Groq AI');
        } else {
          setProviderBadge('Built-in Habitat Engine');
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open]);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || loading) return;

      const userMsg: ChatMessage = {
        id: `usr-${Date.now().toString(36)}`,
        role: 'user',
        content: trimmed,
      };

      setMessages((prev) => [...prev, userMsg]);
      setInput('');
      setLoading(true);

      try {
        const currentStore = useHabitatStore.getState();
        const context = buildAssistantContext(
          currentStore.design,
          currentStore.score,
          currentStore.activeTab
        );
        const historyPayload = messages.slice(-6).map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const resp = await fetch('/api/assistant-chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: trimmed,
            history: historyPayload,
            context,
          }),
        });

        const data = (await resp.json()) as {
          mode?: string;
          message?: string;
          error?: string;
          assistant?: {
            provider: string;
            model: string;
            naturalLanguageMetrics: string;
            recommendations: string[];
            reply: string;
            actions: AssistantAction[];
          };
        };

        if (data.mode === 'ai' && data.assistant) {
          const payload = data.assistant;
          setProviderBadge(
            payload.provider === 'nvidia'
              ? 'Nemotron 3.5 VL'
              : payload.provider === 'gemini'
              ? 'Gemini Fallback'
              : 'Groq Fallback'
          );

          let execution: ExecutionSummary | undefined;
          let finalReply = payload.reply;
          if (payload.actions.length > 0) {
            execution = executeAssistantActions(payload.actions);
          }

          // Safety net: if AI returned empty actions OR no-op actions while user asked for an edit (or AI reply claimed an edit)
          const replyClaimsEdit =
            /\b(?:resizing|updating|fixing|moving|adding|removing|deleting|rotating|swapping|optimizing|expanding|resized|updated|fixed|moved|added|removed)\b/i.test(
              payload.reply
            );
          const promptIsEdit =
            /\b(?:fix|resize|move|shift|reposition|add|create|delete|remove|rotate|swap|optimize|maximize|boost|expand|shrink|widen|lengthen|set|change|rename|rebuild|isolate|repair|open|close|attach|detach)\b/i.test(
              trimmed
            );

          if ((!execution || !execution.changedDesign) && (promptIsEdit || replyClaimsEdit)) {
            const latestStore = useHabitatStore.getState();
            const safetyFallback = parseLocalFallbackActions(
              trimmed,
              latestStore.design,
              latestStore.score
            );
            if (safetyFallback.actions.length > 0) {
              const fbExec = executeAssistantActions(safetyFallback.actions);
              if (fbExec.changedDesign || fbExec.executedDescriptions.length > 0) {
                execution = fbExec;
                if (!payload.reply.trim()) {
                  finalReply = safetyFallback.reply;
                }
              }
            } else if (replyClaimsEdit && payload.actions.length === 0) {
              finalReply = `${payload.reply} (No valid CAD modification action could be applied — please specify the target room or module.)`;
            }
          }

          if (execution?.changedDesign) {
            showToast(
              `Assistant updated habitat (${execution.beforeScore}% → ${execution.afterScore}%)`,
              'success'
            );
          }

          setMessages((prev) => [
            ...prev,
            {
              id: `ast-${Date.now().toString(36)}`,
              role: 'assistant',
              content: finalReply,
              naturalLanguageMetrics: payload.naturalLanguageMetrics || undefined,
              recommendations:
                payload.recommendations.length > 0 ? payload.recommendations : undefined,
              execution:
                execution && (execution.executedDescriptions.length > 0 || execution.changedDesign)
                  ? execution
                  : undefined,
            },
          ]);
          return;
        }

        // Local intelligent fallback if server key is not configured or unreachable
        const fallbackParsed = parseLocalFallbackActions(
          trimmed,
          currentStore.design,
          currentStore.score
        );
        let execution: ExecutionSummary | undefined;
        if (fallbackParsed.actions.length > 0) {
          execution = executeAssistantActions(fallbackParsed.actions);
          if (execution.changedDesign) {
            showToast(
              `Assistant updated habitat (${execution.beforeScore}% → ${execution.afterScore}%)`,
              'success'
            );
          }
        }
        const brief = fallbackParsed.showDiagnosticCards
          ? buildLocalMetricsNarrative(
              useHabitatStore.getState().design,
              useHabitatStore.getState().score
            )
          : null;

        setMessages((prev) => [
          ...prev,
          {
            id: `ast-${Date.now().toString(36)}`,
            role: 'assistant',
            content: fallbackParsed.reply,
            naturalLanguageMetrics: brief ? brief.naturalLanguageMetrics : undefined,
            recommendations: brief ? brief.recommendations : undefined,
            execution:
              execution && (execution.executedDescriptions.length > 0 || execution.changedDesign)
                ? execution
                : undefined,
            isFallback: true,
          },
        ]);
      } catch {
        const currentStore = useHabitatStore.getState();
        const fallbackParsed = parseLocalFallbackActions(
          trimmed,
          currentStore.design,
          currentStore.score
        );
        let execution: ExecutionSummary | undefined;
        if (fallbackParsed.actions.length > 0) {
          execution = executeAssistantActions(fallbackParsed.actions);
          if (execution.changedDesign) {
            showToast(
              `Assistant updated habitat (${execution.beforeScore}% → ${execution.afterScore}%)`,
              'success'
            );
          }
        }
        const brief = fallbackParsed.showDiagnosticCards
          ? buildLocalMetricsNarrative(
              useHabitatStore.getState().design,
              useHabitatStore.getState().score
            )
          : null;

        setMessages((prev) => [
          ...prev,
          {
            id: `ast-${Date.now().toString(36)}`,
            role: 'assistant',
            content: fallbackParsed.reply,
            naturalLanguageMetrics: brief ? brief.naturalLanguageMetrics : undefined,
            recommendations: brief ? brief.recommendations : undefined,
            execution:
              execution && (execution.executedDescriptions.length > 0 || execution.changedDesign)
                ? execution
                : undefined,
            isFallback: true,
          },
        ]);
      } finally {
        setLoading(false);
      }
    },
    [loading, messages, showToast]
  );

  // Focus input when opened
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, [open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  };

  const handleRevealChange = (
    execution: ExecutionSummary,
    targetMode: '2d' | '3d',
    switchToEditor = false
  ) => {
    if (execution.focusZoneId) {
      selectZone(execution.focusZoneId);
    } else if (execution.focusModuleId) {
      selectModule(execution.focusModuleId);
    }
    setViewportMode(targetMode);
    if (switchToEditor || activeTab === 'analysis') {
      setActiveTab('edit');
    }
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      {/* Compact Corner Trigger Button */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Open Orbit AI Assistant"
        className={`flex items-center gap-1 sm:gap-1.5 rounded-[7px] border px-2 py-1 sm:px-2.5 sm:py-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
          open
            ? 'border-hf-primary bg-hf-primary text-hf-on-accent'
            : 'border-hf-primary/60 bg-hf-elevated text-hf-text hover:border-hf-primary'
        }`}
      >
        <Bot className={`h-3.5 w-3.5 ${open ? 'text-hf-on-accent' : 'text-hf-primary'}`} />
        <span>Orbit</span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Dropdown Chat Drawer */}
      {open && (
        <div
          role="dialog"
          aria-label="Orbit AI Assistant"
          className="fixed inset-x-2 bottom-2 z-[65] flex max-h-[76vh] flex-col overflow-hidden rounded-[10px] border border-hf-border bg-hf-panel shadow-2xl sm:inset-x-auto sm:bottom-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-[min(92vw,430px)] sm:max-h-[min(82vh,640px)]"
        >
          {/* Panel Header */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hf-border bg-hf-workspace px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border border-hf-primary/40 bg-hf-elevated text-hf-primary">
                <Sparkles className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-display text-sm font-bold text-hf-text truncate">
                    Orbit
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                      score.status === 'Optimal'
                        ? 'bg-hf-success/15 text-hf-success'
                        : score.status === 'Caution'
                        ? 'bg-hf-warning/15 text-hf-warning'
                        : 'bg-hf-danger/15 text-hf-danger'
                    }`}
                  >
                    {score.overallScore}%
                  </span>
                </div>
                <div className="text-[11px] text-hf-subtle truncate">{providerBadge}</div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={loading}
                onClick={() =>
                  sendMessage(
                    'Diagnose my current habitat layout: explain the biggest bottleneck, daily crew living impact, emergency risks, and concrete steps to improve.'
                  )
                }
                title="Refresh layout diagnosis & recommendations"
                className="flex items-center gap-1 rounded-[7px] border border-hf-border bg-hf-elevated px-2 py-1 text-xs font-medium text-hf-text hover:border-hf-primary disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 text-hf-primary ${loading ? 'animate-spin' : ''}`} />
                <span>Diagnose</span>
              </button>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setMessages([]);
                  }}
                  title="Clear chat"
                  aria-label="Clear chat"
                  className="rounded-[7px] p-1.5 text-hf-muted hover:bg-hf-elevated hover:text-hf-text"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Close assistant"
                aria-label="Close assistant"
                className="rounded-[7px] p-1.5 text-hf-muted hover:bg-hf-elevated hover:text-hf-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Scrollable Chat Body */}
          <div className="flex-1 min-h-[200px] overflow-y-auto px-3.5 py-3 space-y-2.5">
            {/* Compact Status & Quick Action Strip */}
            <div className="rounded-[8px] border border-hf-border bg-hf-main/70 px-2.5 py-2 text-xs space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-[11px] text-hf-subtle">
                    {design.mission.crewSize} Crew · {design.mission.durationDays}d · {design.modules.length} Mod{design.modules.length === 1 ? '' : 's'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowConflicts((v) => !v)}
                    className={`rounded px-1.5 py-0.5 text-[11px] font-semibold transition-colors ${
                      localBrief.conflictCount > 0
                        ? 'bg-hf-warning/15 text-hf-warning hover:bg-hf-warning/25'
                        : 'bg-hf-success/15 text-hf-success'
                    }`}
                  >
                    {localBrief.conflictCount} conflict{localBrief.conflictCount === 1 ? '' : 's'}
                    {localBrief.conflictCount > 0 ? (showConflicts ? ' ▲' : ' ▼') : ''}
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  {localBrief.conflictCount > 0 && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => sendMessage('Fix all conflicts')}
                      className="rounded-[6px] border border-hf-border bg-hf-elevated px-2 py-0.5 text-[11px] font-semibold text-hf-text hover:border-hf-primary disabled:opacity-50"
                    >
                      Fix All
                    </button>
                  )}
                  {score.overallScore < 92 && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => sendMessage('Maximize layout score')}
                      className="rounded-[6px] bg-hf-primary px-2 py-0.5 text-[11px] font-semibold text-hf-on-accent hover:bg-hf-primary-hover disabled:opacity-50"
                    >
                      Boost Score
                    </button>
                  )}
                </div>
              </div>

              {showConflicts && localBrief.conflicts.length > 0 && (
                <ul className="space-y-1 border-t border-hf-border/70 pt-1.5">
                  {localBrief.conflicts.map((c) => (
                    <li
                      key={c.id}
                      className="flex items-center gap-1.5 text-[11px] text-hf-muted leading-snug"
                    >
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          c.severity === 'critical'
                            ? 'bg-hf-danger'
                            : c.severity === 'major'
                            ? 'bg-hf-warning'
                            : 'bg-hf-primary'
                        }`}
                      />
                      <span className="text-hf-text">{c.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {messages.length === 0 && !loading && (
              <div className="rounded-[8px] border border-dashed border-hf-border px-3 py-3 text-center text-xs text-hf-muted">
                Ask Orbit to add or resize modules, change sides, add interior zones, or boost your score.
              </div>
            )}
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                {msg.role === 'user' ? (
                  <div className="max-w-[88%] rounded-[10px] bg-hf-primary px-3 py-2 text-xs font-medium text-hf-on-accent leading-relaxed">
                    {msg.content}
                  </div>
                ) : (
                  <div className="w-full space-y-2 rounded-[10px] border border-hf-border bg-hf-workspace p-3 text-xs text-hf-text">
                    {msg.naturalLanguageMetrics && (
                      <div className="rounded-[7px] border border-hf-border/70 bg-hf-panel px-2.5 py-2">
                        <div className="text-[11px] font-semibold text-hf-primary">
                          What Your Numbers Mean
                        </div>
                        <p className="mt-0.5 leading-relaxed text-hf-muted">
                          {msg.naturalLanguageMetrics}
                        </p>
                      </div>
                    )}

                    <p className="whitespace-pre-line leading-relaxed text-hf-text">{msg.content}</p>

                    {msg.recommendations && msg.recommendations.length > 0 && (
                      <div className="space-y-1 pt-0.5">
                        <div className="text-[11px] font-semibold text-hf-warning">
                          Recommendations to Improve
                        </div>
                        <ul className="space-y-1">
                          {msg.recommendations.map((rec, i) => (
                            <li
                              key={i}
                              className="flex items-start justify-between gap-2 rounded-[7px] bg-hf-panel/80 px-2.5 py-1.5 leading-snug text-hf-muted"
                            >
                              <span>• {rec}</span>
                              <button
                                type="button"
                                disabled={loading}
                                onClick={() => sendMessage(`Please execute this recommendation: ${rec}`)}
                                className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold text-hf-primary hover:bg-hf-elevated"
                              >
                                Apply
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {msg.execution && (
                      <div className="rounded-[7px] border border-hf-success/40 bg-hf-panel p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-hf-success">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Executed Automatically
                          </span>
                          {msg.execution.changedDesign && (
                            <span className="font-mono text-[11px] font-bold text-hf-text tabular-nums">
                              {msg.execution.beforeScore}% →{' '}
                              <span
                                className={
                                  msg.execution.afterScore >= msg.execution.beforeScore
                                    ? 'text-hf-success'
                                    : 'text-hf-warning'
                                }
                              >
                                {msg.execution.afterScore}%
                              </span>
                            </span>
                          )}
                        </div>

                        <ul className="space-y-1 text-[11px] text-hf-muted">
                          {msg.execution.executedDescriptions.map((desc, idx) => (
                            <li key={idx} className="flex items-start gap-1.5">
                              <Wrench className="mt-0.5 h-3 w-3 shrink-0 text-hf-primary" />
                              <span>{desc}</span>
                            </li>
                          ))}
                        </ul>

                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() => handleRevealChange(msg.execution!, '2d', true)}
                            className="flex items-center gap-1 rounded-[6px] border border-hf-border bg-hf-elevated px-2 py-1 text-[11px] font-semibold text-hf-text hover:border-hf-primary"
                          >
                            <Layers className="h-3 w-3 text-hf-primary" />
                            Show 2D Plan
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRevealChange(msg.execution!, '3d', true)}
                            className="flex items-center gap-1 rounded-[6px] border border-hf-border bg-hf-elevated px-2 py-1 text-[11px] font-semibold text-hf-text hover:border-hf-primary"
                          >
                            <Box className="h-3 w-3 text-hf-primary" />
                            Show 3D View
                          </button>
                          {activeTab === 'analysis' && (
                            <button
                              type="button"
                              onClick={() => handleRevealChange(msg.execution!, '2d', true)}
                              className="flex items-center gap-1 rounded-[6px] bg-hf-primary px-2 py-1 text-[11px] font-semibold text-hf-on-accent hover:bg-hf-primary-hover"
                            >
                              <span>Open Editor</span>
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                          {msg.execution.changedDesign && past.length > 0 && (
                            <button
                              type="button"
                              onClick={undo}
                              className="ml-auto flex items-center gap-1 rounded-[6px] border border-hf-border px-2 py-1 text-[11px] font-medium text-hf-muted hover:text-hf-text"
                            >
                              <Undo2 className="h-3 w-3" />
                              Undo
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="flex items-center gap-2 rounded-[10px] border border-hf-border bg-hf-workspace px-3 py-2.5 text-xs text-hf-muted">
                <Sparkles className="h-3.5 w-3.5 animate-pulse text-hf-primary" />
                <span>Analyzing habitat &amp; preparing response…</span>
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>

          {/* Quick Command Chips */}
          <div className="flex flex-wrap gap-1.5 border-t border-hf-border bg-hf-workspace px-3 py-2">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={loading}
                onClick={() => sendMessage(q)}
                className="rounded-[6px] border border-hf-border bg-hf-elevated px-2 py-1 text-[11px] font-medium text-hf-muted hover:border-hf-primary hover:text-hf-text disabled:opacity-50 transition-colors"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Chat Input Form */}
          <form
            onSubmit={handleSubmit}
            className="flex items-end gap-2 border-t border-hf-border bg-hf-panel p-2.5"
          >
            <textarea
              ref={inputRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask about metrics or say e.g. 'change the sleep module and build around it'..."
              className="flex-1 resize-none rounded-[7px] border border-hf-border bg-hf-workspace px-2.5 py-1.5 text-xs text-hf-text placeholder:text-hf-subtle focus:border-hf-primary focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send message"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[7px] bg-hf-primary text-hf-on-accent hover:bg-hf-primary-hover disabled:opacity-45 transition-colors"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
