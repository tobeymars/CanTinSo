const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:3000/api/v1";
const TOKEN_KEY = "cantinso_access_token";

export type AttendanceEvent = {
  id: string;
  schoolId: string;
  studentId: string | null;
  deviceId: string;
  deviceSerialNo: string;
  employeeNoString: string;
  major: number;
  minor: number;
  occurredAt: string;
  attendanceStatus: string | null;
  currentVerifyMode: string | null;
  student: {
    id: string;
    code: string;
    name: string;
    classroom: {
      name: string;
    } | null;
  } | null;
};

export async function getAttendanceEvents(
  limit = 200,
): Promise<AttendanceEvent[]> {
  const token = sessionStorage.getItem(TOKEN_KEY);

  if (!token) {
    throw new Error("Chưa đăng nhập hoặc không tìm thấy JWT.");
  }

  const response = await fetch(`${API_BASE_URL}/attendance?limit=${limit}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const result = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(result?.message || "Không thể tải dữ liệu điểm danh.");
  }

  return result as AttendanceEvent[];
}

/** Authenticated SSE push for the active school's Hikvision attendance events.
 * SSE only announces a change: the UI reloads data via the scoped GET endpoint.
 * An occasional fallback refresh in the screen covers lost connections. */
export async function streamAttendance(
  onChange: () => void,
  signal: AbortSignal,
): Promise<void> {
  let retryMs = 1000;
  while (!signal.aborted) {
    const token = sessionStorage.getItem(TOKEN_KEY);
    if (!token) return;
    try {
      const response = await fetch(`${API_BASE_URL}/attendance/stream`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
        signal,
        cache: 'no-store',
      });
      if (response.status === 401 || response.status === 403) return;
      if (!response.ok || !response.body) throw new Error('Không kết nối được luồng điểm danh.');
      retryMs = 1000;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (!signal.aborted) {
        const part = await reader.read();
        if (part.done) break;
        buffer += decoder.decode(part.value, { stream: true });
        const chunks = buffer.split(/\r?\n\r?\n/);
        buffer = chunks.pop() ?? '';
        for (const chunk of chunks) {
          if (chunk.split(/\r?\n/).some(line => line.startsWith('data:') && line.includes('"changed"'))) {
            onChange();
          }
        }
      }
    } catch {
      if (signal.aborted) return;
    }
    if (signal.aborted) return;
    await new Promise<void>(resolve => {
      const timeout = setTimeout(resolve, retryMs);
      signal.addEventListener('abort', () => { clearTimeout(timeout); resolve(); }, { once: true });
    });
    retryMs = Math.min(retryMs * 2, 15000);
    if (!signal.aborted) onChange();
  }
}
