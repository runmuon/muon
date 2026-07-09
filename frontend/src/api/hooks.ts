import {
  useQuery,
  useMutation,
  useQueryClient,
  keepPreviousData,
} from '@tanstack/react-query';
import { api } from './client';
import { analyticsQuery, paramsKey, type AnalyticsParams } from './params';
import type {
  AuthResponse,
  ErrorInsight,
  ErrorsResponse,
  EventRow,
  Funnel,
  FunnelDetail,
  FunnelReport,
  Goal,
  MetricType,
  Overview,
  Paged,
  StatsWithComparison,
  Timeseries,
  User,
  Website,
  XY,
} from './types';

/* ------------------------------- Auth ---------------------------------- */

export function useLogin() {
  return useMutation({
    mutationFn: (body: { username: string; password: string }) =>
      api.post<AuthResponse>('/auth/login', body, { anonymous: true }),
  });
}

export function useRegister() {
  return useMutation({
    mutationFn: (body: { email: string; password: string; display_name: string }) =>
      api.post<AuthResponse>('/auth/register', body, { anonymous: true }),
  });
}

export function useMe(enabled = true) {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<User>('/me'),
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/* ----------------------------- Projects -------------------------------- */

export function useWebsites() {
  return useQuery({
    queryKey: ['websites'],
    queryFn: () => api.get<Paged<Website>>('/websites', { pageSize: 200 }),
    staleTime: 60_000,
  });
}

export function useWebsite(id: string | undefined) {
  return useQuery({
    queryKey: ['website', id],
    queryFn: () => api.get<Website>(`/websites/${id}`),
    enabled: !!id,
    staleTime: 60_000,
  });
}

export function useCreateWebsite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; domain?: string; kind?: string }) =>
      api.post<Website>('/websites', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['websites'] }),
  });
}

export function useUpdateWebsite(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name?: string; domain?: string }) =>
      api.post<Website>(`/websites/${id}`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['websites'] });
      qc.invalidateQueries({ queryKey: ['website', id] });
    },
  });
}

export function useDeleteWebsite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<{ ok: boolean }>(`/websites/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['websites'] }),
  });
}

/* ---------------------------- Analytics -------------------------------- */

const ANALYTICS_OPTS = {
  placeholderData: keepPreviousData,
  staleTime: 30_000,
};

export function useOverview(id: string, p: AnalyticsParams) {
  return useQuery({
    queryKey: ['overview', id, paramsKey(p)],
    queryFn: ({ signal }) => api.get<Overview>(`/websites/${id}/overview`, analyticsQuery(p), signal),
    ...ANALYTICS_OPTS,
  });
}

export function useStats(id: string, p: AnalyticsParams) {
  return useQuery({
    queryKey: ['stats', id, paramsKey(p)],
    queryFn: ({ signal }) =>
      api.get<StatsWithComparison>(`/websites/${id}/stats`, analyticsQuery(p), signal),
    ...ANALYTICS_OPTS,
  });
}

export function usePageviews(id: string, p: AnalyticsParams) {
  return useQuery({
    queryKey: ['pageviews', id, paramsKey(p)],
    queryFn: ({ signal }) =>
      api.get<Timeseries>(`/websites/${id}/pageviews`, analyticsQuery(p), signal),
    ...ANALYTICS_OPTS,
  });
}

export function useMetrics(id: string, type: MetricType, p: AnalyticsParams, limit = 50) {
  return useQuery({
    queryKey: ['metrics', id, type, limit, paramsKey(p)],
    queryFn: ({ signal }) =>
      api.get<XY[]>(`/websites/${id}/metrics`, analyticsQuery(p, { type, limit }), signal),
    ...ANALYTICS_OPTS,
  });
}

export function useEvents(id: string, p: AnalyticsParams, page: number, pageSize = 25) {
  return useQuery({
    queryKey: ['events', id, page, pageSize, paramsKey(p)],
    queryFn: ({ signal }) =>
      api.get<Paged<EventRow>>(`/websites/${id}/events`, analyticsQuery(p, { page, pageSize }), signal),
    ...ANALYTICS_OPTS,
  });
}

/* ------------------------------ Errors --------------------------------- */

export function useErrors(id: string, p: AnalyticsParams) {
  return useQuery({
    queryKey: ['errors', id, paramsKey(p)],
    queryFn: ({ signal }) => api.get<ErrorsResponse>(`/websites/${id}/errors`, analyticsQuery(p), signal),
    ...ANALYTICS_OPTS,
  });
}

export function useErrorTimeseries(id: string, p: AnalyticsParams) {
  return useQuery({
    queryKey: ['errors-ts', id, paramsKey(p)],
    queryFn: ({ signal }) =>
      api.get<{ errors: XY[] }>(`/websites/${id}/errors/timeseries`, analyticsQuery(p), signal),
    ...ANALYTICS_OPTS,
  });
}

export function useErrorInsights(id: string, p: AnalyticsParams) {
  return useQuery({
    queryKey: ['errors-insights', id, paramsKey(p)],
    queryFn: ({ signal }) =>
      api.get<{ insights: ErrorInsight[] }>(`/websites/${id}/errors/insights`, analyticsQuery(p), signal),
    ...ANALYTICS_OPTS,
  });
}

/* ------------------------------ Funnels -------------------------------- */

export function useFunnels(id: string) {
  return useQuery({
    queryKey: ['funnels', id],
    queryFn: () => api.get<Funnel[]>(`/websites/${id}/funnels`),
    staleTime: 30_000,
  });
}

export function useFunnel(id: string, fid: string | undefined) {
  return useQuery({
    queryKey: ['funnel', id, fid],
    queryFn: () => api.get<FunnelDetail>(`/websites/${id}/funnels/${fid}`),
    enabled: !!fid,
  });
}

export function useFunnelReport(id: string, fid: string | undefined, p: AnalyticsParams) {
  return useQuery({
    queryKey: ['funnel-report', id, fid, paramsKey(p)],
    queryFn: ({ signal }) =>
      api.get<FunnelReport>(
        `/websites/${id}/funnels/${fid}/report`,
        { startAt: p.range.startAt, endAt: p.range.endAt },
        signal,
      ),
    enabled: !!fid,
    ...ANALYTICS_OPTS,
  });
}

export interface CreateFunnelBody {
  name: string;
  steps: { name: string; kind: 'pageview' | 'event'; matchValue: string }[];
}

export function useCreateFunnel(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateFunnelBody) => api.post<{ id: string; name: string }>(`/websites/${id}/funnels`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['funnels', id] }),
  });
}

export function useDeleteFunnel(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fid: string) => api.del<{ ok: boolean }>(`/websites/${id}/funnels/${fid}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['funnels', id] }),
  });
}

/* ------------------------------- Goals --------------------------------- */

export function useGoals(id: string, p: AnalyticsParams) {
  return useQuery({
    queryKey: ['goals', id, paramsKey(p)],
    queryFn: ({ signal }) =>
      api.get<Goal[]>(`/websites/${id}/goals`, { startAt: p.range.startAt, endAt: p.range.endAt }, signal),
    ...ANALYTICS_OPTS,
  });
}

export function useCreateGoal(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; kind: string; matchValue: string }) =>
      api.post<Goal>(`/websites/${id}/goals`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['goals', id] }),
  });
}
