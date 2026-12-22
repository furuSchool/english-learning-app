export async function getActivityLogs(days = 365): Promise<{ date: string; task_count: number }[]> {
  const res = await fetch(`/api/activity?days=${days}`, { cache: 'no-store' })
  if (!res.ok) return []
  return (await res.json()) as { date: string; task_count: number }[]
}
