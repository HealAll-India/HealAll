import type { Metadata } from "next";

import PostDetailClient from "./post-detail-client";
import { getPublicPost } from "@/lib/api/public";

const SITE_URL = "https://healallindia.com";

const CATEGORY_LABEL: Record<string, string> = {
  emotional_support: "Emotional Support",
  mentorship: "Mentorship",
  skill_sharing: "Skill Sharing",
  navigation: "Navigation",
  on_ground: "On-Ground Help",
  urgent: "Urgent Help"
};

const URGENCY_LABEL: Record<string, string> = {
  low: "Low priority",
  normal: "Standard",
  high: "High priority",
  critical: "Critical"
};

interface RouteParams {
  params: Promise<{ postId: string }>;
}

export async function generateMetadata({ params }: RouteParams): Promise<Metadata> {
  const { postId } = await params;
  const post = await getPublicPost(postId);
  // Requests are for members, so search engines never list one. A link that
  // someone shares still gets a preview, with the city and no name.
  const robots = { index: false, follow: false };

  if (!post) {
    // Members can still read a closed request, and its author a draft, so don't call it gone.
    return { title: "Help request · HealAll", description: "This help request isn't public.", robots };
  }

  const urgency = URGENCY_LABEL[post.urgency] ?? post.urgency;
  const category = CATEGORY_LABEL[post.category] ?? post.category;
  const title = `${post.title} · HealAll`;
  const snippet = post.description.length > 160
    ? post.description.slice(0, 157).trimEnd() + "…"
    : post.description;
  const description = `${urgency} · ${category} · ${post.city}. ${snippet}`;
  const url = `${SITE_URL}/posts/${postId}`;

  return {
    title,
    description,
    robots,
    openGraph: {
      title,
      description,
      url,
      siteName: "HealAll",
      locale: "en_IN",
      type: "article"
      // OG image is auto-discovered from ./opengraph-image.tsx by Next.
    },
    twitter: {
      card: "summary_large_image",
      title,
      description
    }
  };
}

export default function PostDetailPage() {
  return <PostDetailClient />;
}
