"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Brain, ChevronDown, Check, Layers, X } from "lucide-react";
import { AREAS } from "@/config/areas";
import { cn } from "@/lib/utils";
import { getSupabaseBrowser } from "@/lib/supabase";
import { getCatsForUser } from "@/lib/data/cats";
import {
  getMonumentIconOrDefault,
  normalizeMonumentIconInput,
} from "@/lib/monuments/icon";
import type { CatRow } from "@/lib/types/cat";
import type { SkillRow } from "@/lib/types/skill";

const UNCATEGORIZED_GROUP_ID = "__uncategorized__";
const UNCATEGORIZED_GROUP_LABEL = "Uncategorized";

type MonumentCreationFormProps = {
  onCreate?: () => void;
  onCancel?: () => void;
  submitLabel?: string;
  submitButtonClassName?: string;
  variant?: "default" | "dialog";
  defaultAreaId?: string | null;
  onLimitReached?: () => void;
};

type SkillGroup = {
  id: string;
  label: string;
  skills: SkillRow[];
};

export function MonumentCreationForm({
  onCreate,
  onCancel,
  submitLabel = "Create monument",
  submitButtonClassName,
  variant = "default",
  defaultAreaId = null,
  onLimitReached,
}: MonumentCreationFormProps) {
  const router = useRouter();
  const supabase = getSupabaseBrowser();
  const [title, setTitle] = useState("");
  const [emoji, setEmoji] = useState("🏛️");
  const [areaId, setAreaId] = useState(defaultAreaId ?? "");
  const [skills, setSkills] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [availableSkills, setAvailableSkills] = useState<SkillRow[]>([]);
  const [categories, setCategories] = useState<CatRow[]>([]);
  const [skillsLoading, setSkillsLoading] = useState(true);
  const [skillsError, setSkillsError] = useState<string | null>(null);

  useEffect(() => {
    if (defaultAreaId) {
      setAreaId(defaultAreaId);
    }
  }, [defaultAreaId]);

  useEffect(() => {
    if (!supabase) {
      setSkillsLoading(false);
      setAvailableSkills([]);
      return;
    }

    let cancelled = false;

    const fetchDashboardDefaults = async () => {
      try {
        await fetch("/api/dashboard", { cache: "no-store" });
      } catch {
        // ignore - seeding is best-effort
      }
    };

    async function loadSkills() {
      setSkillsLoading(true);
      setSkillsError(null);

      try {
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError) throw userError;
        if (!user) {
          if (!cancelled) {
            setAvailableSkills([]);
            setSkills([]);
          }
          return;
        }

        const fetchData = async () =>
          Promise.all([
            supabase
              .from("skills")
              .select("id, name, icon, cat_id")
              .eq("user_id", user.id)
              .order("name", { ascending: true }),
            getCatsForUser(user.id, supabase),
          ]);

        let [skillsResult, categoriesData] = await fetchData();
        const shouldSeedDefaults =
          (skillsResult.data?.length ?? 0) === 0 && categoriesData.length === 0;
        if (shouldSeedDefaults) {
          await fetchDashboardDefaults();
          [skillsResult, categoriesData] = await fetchData();
        }

        if (skillsResult.error) throw skillsResult.error;

        if (!cancelled) {
          const safeSkills = (skillsResult.data ?? []) as SkillRow[];
          setAvailableSkills(safeSkills);
          setCategories(categoriesData);
          setSkills((prev) =>
            prev.filter((skillId) => safeSkills.some((skill) => skill.id === skillId)),
          );
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Failed to load skills", err);
          setAvailableSkills([]);
          setCategories([]);
          setSkillsError("Unable to load your skills right now.");
        }
      } finally {
        if (!cancelled) {
          setSkillsLoading(false);
        }
      }
    }

    loadSkills();

    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const toggleSkill = (value: string) => {
    setSkills((prev) =>
      prev.includes(value) ? prev.filter((skill) => skill !== value) : [...prev, value],
    );
  };

  const categoryLookup = useMemo(() => {
    const map = new Map<string, string>();
    categories.forEach((category) => {
      map.set(category.id, category.name?.trim() ?? "");
    });
    return map;
  }, [categories]);

  const groupedAvailableSkills = useMemo(() => {
    const groups = new Map<string, SkillGroup>();

    availableSkills.forEach((skill) => {
      const groupId = skill.cat_id ?? UNCATEGORIZED_GROUP_ID;
      const label =
        groupId === UNCATEGORIZED_GROUP_ID
          ? UNCATEGORIZED_GROUP_LABEL
          : categoryLookup.get(groupId) || UNCATEGORIZED_GROUP_LABEL;
      const existing = groups.get(groupId);
      if (existing) {
        existing.skills.push(skill);
      } else {
        groups.set(groupId, { id: groupId, label, skills: [skill] });
      }
    });

    const ordered: SkillGroup[] = [];

    categories.forEach((category) => {
      const group = groups.get(category.id);
      if (group) {
        group.label = category.name?.trim() || group.label;
        ordered.push({ id: category.id, label: group.label, skills: group.skills });
        groups.delete(category.id);
      }
    });

    const uncategorizedGroup = groups.get(UNCATEGORIZED_GROUP_ID);
    if (uncategorizedGroup) {
      ordered.push({
        id: UNCATEGORIZED_GROUP_ID,
        label: UNCATEGORIZED_GROUP_LABEL,
        skills: uncategorizedGroup.skills,
      });
      groups.delete(UNCATEGORIZED_GROUP_ID);
    }

    for (const [groupId, group] of groups) {
      ordered.push({ id: groupId, label: group.label, skills: group.skills });
    }

    return ordered;
  }, [availableSkills, categories, categoryLookup]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!supabase) {
      setError("Supabase not configured");
      return;
    }

    setLoading(true);
    setError(null);

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      setError("Not authenticated");
      setLoading(false);
      return;
    }

    if (!areaId) {
      setError("Select an Area for this Monument.");
      setLoading(false);
      return;
    }

    const nextEmoji = getMonumentIconOrDefault(emoji);

    const { error: insertError } = await supabase
      .from("monuments")
      .insert({
        title,
        emoji: nextEmoji,
        user_id: user.id,
        area_id: areaId,
      });

    if (insertError) {
      if (insertError.message.includes("MONUMENT_LIMIT_REACHED")) {
        setLoading(false);

        if (onLimitReached) {
          onLimitReached();
        } else {
          setError("MONUMENT_LIMIT_REACHED");
        }

        return;
      }

      setError(insertError.message);
      setLoading(false);
      return;
    }


    setLoading(false);
    if (onCreate) {
      onCreate();
      return;
    }

    router.push("/monuments");
    router.refresh();
  }

  const isDialogVariant = variant === "dialog";
  const labelClassName = isDialogVariant
    ? "sr-only"
    : "text-xs font-semibold uppercase tracking-[0.2em] text-white/70";
  const selectedSkillNames = skills
    .map((id) => availableSkills.find((skill) => skill.id === id)?.name)
    .filter(Boolean)
    .join(", ");
  const dialogFieldSurface = "border !border-white/[0.07] !bg-white/[0.018] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.025)] hover:!bg-white/[0.035] focus:!border-white/[0.13] focus-visible:!border-white/[0.13] focus-visible:ring-0 focus-visible:ring-offset-0";
  const dialogInput = cn(
    "h-12 rounded-md px-0 md:h-14",
    dialogFieldSurface,
  );
  const dialogRow = cn(
    "min-h-12 w-full cursor-pointer rounded-md text-sm font-medium outline-none transition-colors md:min-h-14",
    dialogFieldSurface,
  );

  return (
    <form onSubmit={handleSubmit} className={isDialogVariant ? "space-y-2.5" : "space-y-6"}>
      <div
        className={isDialogVariant
          ? "flex items-center gap-2"
          : "flex flex-row gap-3"}
      >
        <div className={isDialogVariant ? "order-last w-12 shrink-0 md:w-14" : "min-w-[72px] basis-[20%] flex flex-col gap-2"}>
          <Label htmlFor="monument-emoji" className={labelClassName}>
            Icon
          </Label>
          <Input
            id="monument-emoji"
            value={emoji}
            onChange={(event) => setEmoji(normalizeMonumentIconInput(event.target.value))}
            placeholder={isDialogVariant ? "🏛️" : undefined}
            className={isDialogVariant
              ? cn(dialogInput, "text-center text-2xl md:text-3xl")
              : "h-14 rounded-2xl border-white/10 bg-white/[0.05] text-center text-3xl"}
          />
        </div>
        <div className={isDialogVariant ? "min-w-0 flex-1" : "basis-[80%] flex-1 min-w-0 flex flex-col gap-2"}>
          <Label htmlFor="monument-title" className={labelClassName}>
            Title
          </Label>
          <Input
            id="monument-title"
            required
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={isDialogVariant ? "Monument name" : "Name your monument"}
            className={isDialogVariant
              ? cn(dialogInput, "px-3 text-lg font-extrabold leading-tight placeholder:font-extrabold placeholder:text-zinc-500 md:text-xl")
              : "h-12 rounded-xl border-white/10 bg-white/[0.05] text-white placeholder:text-white/40"}
          />
        </div>
      </div>

      {!defaultAreaId ? (
        <div className={isDialogVariant ? "relative" : "space-y-3"}>
          <Label htmlFor="monument-area" className={labelClassName}>
            Area
          </Label>
          {isDialogVariant && (
            <>
              <Layers aria-hidden className="app-muted pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2" />
              <ChevronDown aria-hidden className="app-muted pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2" />
            </>
          )}
          <select
            id="monument-area"
            required
            value={areaId}
            onChange={(event) => setAreaId(event.target.value)}
            className={isDialogVariant
              ? cn(dialogRow, "appearance-none pl-10 pr-8")
              : "h-11 w-full rounded-xl border border-white/10 bg-white/[0.05] px-3 text-sm text-white outline-none"}
          >
            <option value="" disabled>
              {isDialogVariant ? "Select area" : "Select Area"}
            </option>
            {AREAS.map((area) => (
              <option key={area.id} value={area.id}>
                {area.emoji} {area.label}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <div className={isDialogVariant ? undefined : "space-y-3"}>
        {!isDialogVariant && <Label className={labelClassName}>Related skills</Label>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={cn(
                "flex items-center justify-between gap-3 font-medium",
                isDialogVariant
                  ? cn(dialogRow, "px-3 text-left")
                  : "rounded-full border border-white/20 bg-white/[0.04] px-4 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white",
              )}
            >
              {isDialogVariant && <Brain aria-hidden className="app-muted size-5 shrink-0" />}
              {isDialogVariant ? (
                <span className="min-w-0 flex-1 py-2">
                  Related skills
                  {selectedSkillNames && (
                    <span className="app-muted block text-xs font-normal [overflow-wrap:anywhere]">
                      {selectedSkillNames}
                    </span>
                  )}
                </span>
              ) : (
                <span>
                  {skills.length > 0
                    ? `${skills.length} skill${skills.length > 1 ? "s" : ""} selected`
                    : "Select related skills"}
                </span>
              )}
              <ChevronDown aria-hidden className={isDialogVariant ? "app-muted size-4" : "size-4 text-white/70"} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className={cn(
              "z-[230]",
              isDialogVariant
                ? "max-h-[min(320px,var(--radix-dropdown-menu-content-available-height))] w-[var(--radix-dropdown-menu-trigger-width)] rounded-xl border-[var(--border)] p-1.5 shadow-none"
                : "min-w-[260px] border-white/10 bg-[#0b101b] text-white",
            )}
          >
            {skillsLoading ? (
              <DropdownMenuItem disabled className={isDialogVariant ? "app-muted" : "text-white/60"}>
                Loading skills…
              </DropdownMenuItem>
            ) : skillsError ? (
              <DropdownMenuItem disabled className={isDialogVariant ? "text-[var(--accent-red)]" : "text-rose-200"}>
                {skillsError}
              </DropdownMenuItem>
            ) : availableSkills.length === 0 ? (
              <DropdownMenuItem disabled className={isDialogVariant ? "app-muted" : "text-white/60"}>
                No skills found yet.
              </DropdownMenuItem>
            ) : (
              groupedAvailableSkills.map((group, index) => (
                <div
                  key={group.id}
                  className={cn(
                    "text-sm",
                    isDialogVariant ? "space-y-1 p-1" : "space-y-2 border-t border-white/5 px-3 pb-2 pt-3 text-white",
                    index === 0 ? "border-t-0 pt-0" : "",
                  )}
                >
                  <p
                    className={
                      isDialogVariant
                        ? "app-muted px-2 py-1 text-xs font-semibold"
                        : "text-xs font-semibold uppercase tracking-[0.3em] text-white/50"
                    }
                  >
                    {group.label}
                  </p>
                  <div className="flex flex-col gap-1">
                    {group.skills.map((skill) => (
                      <DropdownMenuCheckboxItem
                        key={skill.id}
                        checked={skills.includes(skill.id)}
                        onCheckedChange={() => toggleSkill(skill.id)}
                        className={cn(
                          "gap-3 text-sm",
                          isDialogVariant
                            ? "min-h-10 rounded-md focus:bg-[var(--surface-elevated)] focus:text-[var(--text)]"
                            : "text-white",
                        )}
                      >
                        <span className="text-base">{skill.icon ?? "•"}</span>
                        <span>{skill.name}</span>
                      </DropdownMenuCheckboxItem>
                    ))}
                  </div>
                </div>
              ))
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {!isDialogVariant && skills.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {skills.map((skillId) => {
              const skill = availableSkills.find((item) => item.id === skillId);
              if (!skill) return null;
              return (
                <span
                  key={skillId}
                  className="rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-xs text-white/80"
                >
                  {skill.name}
                </span>
              );
            })}
          </div>
        ) : null}
      </div>

      {error ? (
        <div
          className={
            isDialogVariant
              ? "py-1 text-sm text-[var(--accent-red)]"
              : "rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
          }
        >
          {error}
        </div>
      ) : null}

      {isDialogVariant ? (
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            onClick={onCancel}
            disabled={loading}
            aria-label="Cancel"
            variant="cancelSquare"
            size="iconSquare"
            className="h-8 w-8 shrink-0 drop-shadow-xl touch-manipulation"
          >
            <X className="h-4 w-4" />
          </Button>
          <Button
            type="submit"
            disabled={loading}
            aria-label="Create monument"
            variant="confirmSquare"
            size="iconSquare"
            className="h-8 w-8 shrink-0 drop-shadow-xl touch-manipulation"
          >
            <Check className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={loading}
            className={
              submitButtonClassName ??
              "h-12 rounded-xl bg-gradient-to-r from-slate-600 to-slate-400 text-sm font-semibold text-white shadow-lg transition hover:brightness-110 disabled:cursor-not-allowed"
            }
          >
            {loading ? "Creating..." : submitLabel}
          </Button>
        </div>
      )}
    </form>
  );
}

export default MonumentCreationForm;
