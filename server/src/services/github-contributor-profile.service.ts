import { prisma } from "../db/prisma.js";
import { getGithubAccessToken } from "./github-oauth.service.js";

export interface ContributorProfileData {
  id: string;
  userId: string;
  technologies: string[];
  topics: string[];
  experienceLevel: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
  learningGoals: string[];
  preferredIssueTypes: string[];
  experienceSummary: string | null;
  inferredFromGithub: boolean;
  lastSyncedAt: string | null;
  githubUsername: string | null;
  connectedRepositoriesCount: number;
}

const COMMON_EXTENSIONS_MAP: Record<string, string> = {
  ts: "TypeScript",
  tsx: "React",
  js: "JavaScript",
  jsx: "React",
  py: "Python",
  go: "Go",
  rs: "Rust",
  java: "Java",
  rb: "Ruby",
  php: "PHP",
  cpp: "C++",
  c: "C",
  cs: "C#",
};

export async function getOrCreateContributorProfile(userId: string): Promise<ContributorProfileData> {
  const existing = await prisma.github_user_contributor_profiles.findUnique({
    where: { user_id: userId },
  });

  const user = await prisma.users.findUnique({
    where: { id: userId },
    select: {
      github_username: true,
      github_repository_memberships: { select: { repository_id: true } },
    },
  });

  if (existing) {
    return {
      id: existing.id,
      userId: existing.user_id,
      technologies: (existing.technologies as string[]) || [],
      topics: (existing.topics as string[]) || [],
      experienceLevel: (existing.experience_level as "BEGINNER" | "INTERMEDIATE" | "ADVANCED") || "INTERMEDIATE",
      learningGoals: (existing.learning_goals as string[]) || [],
      preferredIssueTypes: (existing.preferred_issue_types as string[]) || ["good first issue", "help wanted"],
      experienceSummary: existing.experience_summary,
      inferredFromGithub: existing.inferred_from_github,
      lastSyncedAt: existing.last_synced_at ? existing.last_synced_at.toISOString() : null,
      githubUsername: user?.github_username || null,
      connectedRepositoriesCount: user?.github_repository_memberships?.length || 0,
    };
  }

  // If no profile exists, infer from GitHub and CollabSpace
  return syncContributorProfile(userId);
}

export async function syncContributorProfile(userId: string): Promise<ContributorProfileData> {
  const user = await prisma.users.findUnique({
    where: { id: userId },
    select: {
      github_username: true,
      github_repository_memberships: {
        include: {
          repositories: {
            select: { full_name: true },
          },
        },
      },
    },
  });

  const detectedLanguages = new Set<string>();
  const detectedTopics = new Set<string>();
  let repoCount = 0;

  // 1. Analyze GitHub repos if connected
  let token: string | null = null;
  try {
    token = await getGithubAccessToken(userId);
  } catch {
    token = null;
  }

  if (token && user?.github_username) {
    try {
      const response = await fetch("https://api.github.com/user/repos?per_page=50&sort=pushed&affiliation=owner,collaborator", {
        headers: {
          accept: "application/vnd.github+json",
          "User-Agent": "CollabSpace",
          authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
        },
      });

      if (response.ok) {
        const repos = (await response.json()) as Array<{
          language?: string | null;
          topics?: string[];
          fork?: boolean;
          stargazers_count?: number;
        }>;

        repoCount = repos.length;
        for (const repo of repos) {
          if (repo.language) detectedLanguages.add(repo.language);
          if (Array.isArray(repo.topics)) {
            for (const t of repo.topics) detectedTopics.add(t.toLowerCase());
          }
        }
      }
    } catch {
      // Gracefully continue with CollabSpace data
    }
  }

  // 2. CollabSpace repositories joined/contributed
  const collabRepos = user?.github_repository_memberships || [];
  if (detectedLanguages.size === 0) {
    // Add default popular open-source technologies for sensible onboarding
    detectedLanguages.add("TypeScript");
    detectedLanguages.add("JavaScript");
    detectedLanguages.add("Python");
  }

  let inferredLevel: "BEGINNER" | "INTERMEDIATE" | "ADVANCED" = "BEGINNER";
  if (repoCount > 10 || collabRepos.length > 3) {
    inferredLevel = "ADVANCED";
  } else if (repoCount > 2 || collabRepos.length > 0) {
    inferredLevel = "INTERMEDIATE";
  }

  const technologies = Array.from(detectedLanguages).slice(0, 15);
  const topics = Array.from(detectedTopics).slice(0, 15);
  const preferredIssueTypes = ["good first issue", "help wanted", "documentation", "bug"];
  const learningGoals = technologies.includes("Rust") ? ["Go"] : ["Rust", "TypeScript"];

  const summary = user?.github_username
    ? `GitHub contributor @${user.github_username} working with ${technologies.slice(0, 3).join(", ")}.`
    : `Open source contributor focused on ${technologies.slice(0, 3).join(", ")}.`;

  const saved = await prisma.github_user_contributor_profiles.upsert({
    where: { user_id: userId },
    create: {
      user_id: userId,
      technologies,
      topics,
      experience_level: inferredLevel,
      learning_goals: learningGoals,
      preferred_issue_types: preferredIssueTypes,
      experience_summary: summary,
      inferred_from_github: true,
      last_synced_at: new Date(),
    },
    update: {
      technologies,
      topics,
      last_synced_at: new Date(),
    },
  });

  return {
    id: saved.id,
    userId: saved.user_id,
    technologies: (saved.technologies as string[]) || [],
    topics: (saved.topics as string[]) || [],
    experienceLevel: saved.experience_level as "BEGINNER" | "INTERMEDIATE" | "ADVANCED",
    learningGoals: (saved.learning_goals as string[]) || [],
    preferredIssueTypes: (saved.preferred_issue_types as string[]) || [],
    experienceSummary: saved.experience_summary,
    inferredFromGithub: saved.inferred_from_github,
    lastSyncedAt: saved.last_synced_at ? saved.last_synced_at.toISOString() : null,
    githubUsername: user?.github_username || null,
    connectedRepositoriesCount: collabRepos.length,
  };
}

export async function updateContributorProfile(
  userId: string,
  input: {
    technologies: string[];
    topics: string[];
    experience_level: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
    learning_goals: string[];
    preferred_issue_types: string[];
    experience_summary?: string | null | undefined;
  }
): Promise<ContributorProfileData> {
  const updated = await prisma.github_user_contributor_profiles.upsert({
    where: { user_id: userId },
    create: {
      user_id: userId,
      technologies: input.technologies,
      topics: input.topics,
      experience_level: input.experience_level,
      learning_goals: input.learning_goals,
      preferred_issue_types: input.preferred_issue_types,
      experience_summary: input.experience_summary ?? null,
      inferred_from_github: false,
      last_synced_at: new Date(),
    },
    update: {
      technologies: input.technologies,
      topics: input.topics,
      experience_level: input.experience_level,
      learning_goals: input.learning_goals,
      preferred_issue_types: input.preferred_issue_types,
      experience_summary: input.experience_summary ?? null,
      inferred_from_github: false,
      updated_at: new Date(),
    },
  });

  const user = await prisma.users.findUnique({
    where: { id: userId },
    select: {
      github_username: true,
      github_repository_memberships: { select: { repository_id: true } },
    },
  });

  return {
    id: updated.id,
    userId: updated.user_id,
    technologies: (updated.technologies as string[]) || [],
    topics: (updated.topics as string[]) || [],
    experienceLevel: updated.experience_level as "BEGINNER" | "INTERMEDIATE" | "ADVANCED",
    learningGoals: (updated.learning_goals as string[]) || [],
    preferredIssueTypes: (updated.preferred_issue_types as string[]) || [],
    experienceSummary: updated.experience_summary,
    inferredFromGithub: updated.inferred_from_github,
    lastSyncedAt: updated.last_synced_at ? updated.last_synced_at.toISOString() : null,
    githubUsername: user?.github_username || null,
    connectedRepositoriesCount: user?.github_repository_memberships?.length || 0,
  };
}
