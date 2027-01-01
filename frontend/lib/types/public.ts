/** A request without who asked: the API sends a placeholder name, so none is listed here. */
export interface PublicPostDetail {
  id: string;
  title: string;
  description: string;
  category: string;
  urgency: string;
  city: string;
  status: string;
  helper_count: number;
  created_at: string;
}

export interface LandingStatsResponse {
  helped: number;
  verified_members: number;
  active_cases: number;
  cities: number;
  /** Different visitors on visitors_day (India time) and since visitors_since. Absent until the API that counts them is live. */
  visitors_day?: string;
  visitors_today?: number;
  visitors_all_time?: number;
  visitors_since?: string | null;
  generated_at: string;
}
