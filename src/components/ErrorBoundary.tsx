import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let friendly = error.message || 'เกิดข้อผิดพลาดที่ไม่คาดคิด';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error) {
        if (parsed.error.toLowerCase().includes('permission') || parsed.error.toLowerCase().includes('insufficient')) {
          friendly = `ไม่มีสิทธิ์ดำเนินการ (${parsed.operationType ?? 'access'} ที่ ${parsed.path ?? 'database'}) — กรุณาตรวจสอบสถานะบัญชีหรือการยืนยันอีเมล`;
        } else if (parsed.error.toLowerCase().includes('quota') || parsed.error.toLowerCase().includes('resource-exhausted')) {
          friendly = 'ใช้งานเกินโควตาฟรีรายวันของ Cloud Firestore ชั่วคราว กรุณารอรีเซ็ตโควตาหรือแจ้งผู้ดูแลระบบ';
        } else {
          friendly = parsed.error;
        }
      }
    } catch {
      // plain error message
    }
    return { hasError: true, message: friendly };
  }

  componentDidCatch(error: Error): void {
    console.error('Application ErrorBoundary caught:', error);
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
          <div className="w-full max-w-md rounded-xl border border-red-200 bg-white p-6 text-center shadow-xs">
            <AlertTriangle className="mx-auto h-10 w-10 text-red-600" />
            <h1 className="mt-3 text-base font-bold text-slate-900">
              เกิดข้อผิดพลาดในการเชื่อมต่อข้อมูล
            </h1>
            <p className="mt-2 text-xs text-slate-600 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63]"
            >
              <RefreshCw className="h-4 w-4" />
              โหลดหน้าใหม่
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
