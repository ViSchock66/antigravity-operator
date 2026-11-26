using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;

namespace AntigravityOperator {
    internal static class NativeMethods {
        [StructLayout(LayoutKind.Sequential)]
        public struct RECT {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct POINT {
            public int X;
            public int Y;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct SIZE {
            public int cx;
            public int cy;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct BLENDFUNCTION {
            public byte BlendOp;
            public byte BlendFlags;
            public byte SourceConstantAlpha;
            public byte AlphaFormat;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct INPUT {
            public uint type;
            public MOUSEKEYBDHARDWAREINPUT mkhi;
        }

        [StructLayout(LayoutKind.Explicit)]
        public struct MOUSEKEYBDHARDWAREINPUT {
            [FieldOffset(0)] public MOUSEINPUT mi;
            [FieldOffset(0)] public KEYBDINPUT ki;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct MOUSEINPUT {
            public int dx;
            public int dy;
            public uint mouseData;
            public uint dwFlags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct KEYBDINPUT {
            public ushort wVk;
            public ushort wScan;
            public uint dwFlags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        public const uint INPUT_MOUSE = 0;
        public const uint INPUT_KEYBOARD = 1;

        public const uint MOUSEEVENTF_MOVE = 0x0001;
        public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
        public const uint MOUSEEVENTF_LEFTUP = 0x0004;
        public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
        public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
        public const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
        public const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
        public const uint MOUSEEVENTF_WHEEL = 0x0800;
        public const uint MOUSEEVENTF_HWHEEL = 0x01000;
        public const uint MOUSEEVENTF_ABSOLUTE = 0x8000;

        public const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
        public const uint KEYEVENTF_KEYUP = 0x0002;
        public const uint KEYEVENTF_UNICODE = 0x0004;
        public const uint KEYEVENTF_SCANCODE = 0x0008;

        public const uint MAPVK_VK_TO_VSC = 0;
        public const uint MAPVK_VK_TO_VSC_EX = 4;

        public const int SW_RESTORE = 9;
        public const int SW_SHOWNOACTIVATE = 4;
        public const int SRCCOPY = 0x00CC0020;
        public const uint PW_RENDERFULLCONTENT = 0x00000002;
        public const uint WDA_EXCLUDEFROMCAPTURE = 0x00000011;

        public const int WS_EX_LAYERED = 0x00080000;
        public const int WS_EX_TRANSPARENT = 0x00000020;
        public const int WS_EX_TOPMOST = 0x00000008;
        public const int WS_EX_TOOLWINDOW = 0x00000080;
        public const int WS_EX_NOACTIVATE = 0x08000000;

        public const int ULW_ALPHA = 0x00000002;
        public const byte AC_SRC_OVER = 0x00;
        public const byte AC_SRC_ALPHA = 0x01;

        public const uint MOD_ALT = 0x0001;
        public const uint MOD_CONTROL = 0x0002;
        public const uint MOD_SHIFT = 0x0004;
        public const uint MOD_NOREPEAT = 0x4000;
        public const int WM_HOTKEY = 0x0312;

        public const int SM_XVIRTUALSCREEN = 76;
        public const int SM_YVIRTUALSCREEN = 77;
        public const int SM_CXVIRTUALSCREEN = 78;
        public const int SM_CYVIRTUALSCREEN = 79;

        public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        public const uint SWP_NOSIZE = 0x0001;
        public const uint SWP_NOMOVE = 0x0002;
        public const uint SWP_NOACTIVATE = 0x0010;
        public const uint SWP_SHOWWINDOW = 0x0040;

        public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        [DllImport("user32.dll", SetLastError = true)]
        public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

        [DllImport("user32.dll")]
        public static extern uint MapVirtualKeyEx(uint uCode, uint uMapType, IntPtr dwhkl);

        [DllImport("user32.dll")]
        public static extern IntPtr GetKeyboardLayout(uint idThread);

        [DllImport("user32.dll")]
        public static extern short VkKeyScanEx(char ch, IntPtr dwhkl);

        [DllImport("user32.dll")]
        public static extern bool SetCursorPos(int X, int Y);

        [DllImport("user32.dll")]
        public static extern bool GetCursorPos(out POINT lpPoint);

        [DllImport("user32.dll")]
        public static extern int GetSystemMetrics(int nIndex);

        [DllImport("user32.dll")]
        public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        public static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        public static extern bool BringWindowToTop(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

        [DllImport("kernel32.dll")]
        public static extern uint GetCurrentThreadId();

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        public static extern IntPtr OpenDesktop(string lpszDesktop, uint dwFlags, bool fInherit, uint dwDesiredAccess);

        [DllImport("user32.dll")]
        public static extern IntPtr OpenInputDesktop(uint dwFlags, bool fInherit, uint dwDesiredAccess);

        [DllImport("user32.dll")]
        public static extern bool SetThreadDesktop(IntPtr hDesktop);

        [DllImport("user32.dll")]
        public static extern bool EnumDesktopWindows(IntPtr hDesktop, EnumWindowsProc enumProc, IntPtr lParam);

        [DllImport("user32.dll")]
        public static extern IntPtr GetDC(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

        [DllImport("gdi32.dll")]
        public static extern IntPtr CreateCompatibleDC(IntPtr hdc);

        [DllImport("gdi32.dll")]
        public static extern bool DeleteDC(IntPtr hdc);

        [DllImport("gdi32.dll")]
        public static extern IntPtr SelectObject(IntPtr hdc, IntPtr hgdiobj);

        [DllImport("gdi32.dll")]
        public static extern bool DeleteObject(IntPtr hObject);

        [DllImport("gdi32.dll")]
        public static extern bool BitBlt(IntPtr hDest, int nXDest, int nYDest, int nWidth, int nHeight, IntPtr hSrc, int nXSrc, int nYSrc, int dwRop);

        [DllImport("user32.dll")]
        public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdcBlt, uint nFlags);

        [DllImport("user32.dll")]
        public static extern bool SetWindowDisplayAffinity(IntPtr hWnd, uint dwAffinity);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr hdcDst, ref POINT pptDst, ref SIZE psize, IntPtr hdcSrc, ref POINT pptSrc, int crKey, ref BLENDFUNCTION pblend, int dwFlags);

        [DllImport("user32.dll")]
        public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool UnregisterHotKey(IntPtr hWnd, int id);

        [DllImport("dwmapi.dll")]
        public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

        [DllImport("dwmapi.dll")]
        public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

        public static void EnableDpiAwareness() {
            try {
                // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = (IntPtr)(-4)
                if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return;
            } catch {}
            try {
                SetProcessDPIAware();
            } catch {}
        }

        public static Rectangle GetExtendedWindowBounds(IntPtr hwnd) {
            RECT r;
            // DWMWA_EXTENDED_FRAME_BOUNDS = 9
            if (DwmGetWindowAttribute(hwnd, 9, out r, Marshal.SizeOf(typeof(RECT))) == 0) {
                int w = r.Right - r.Left;
                int h = r.Bottom - r.Top;
                if (w > 0 && h > 0) return new Rectangle(r.Left, r.Top, w, h);
            }
            if (GetWindowRect(hwnd, out r)) {
                return new Rectangle(r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top);
            }
            return Rectangle.Empty;
        }

        public static bool IsWindowCloaked(IntPtr hwnd) {
            int cloaked = 0;
            // DWMWA_CLOAKED = 14
            if (DwmGetWindowAttribute(hwnd, 14, out cloaked, sizeof(int)) == 0) {
                return cloaked != 0;
            }
            return false;
        }
    }

    internal sealed class DxgiDuplicator : IDisposable {
        [DllImport("d3d11.dll", CallingConvention = CallingConvention.StdCall)]
        private static extern int D3D11CreateDevice(
            IntPtr pAdapter,
            int driverType,
            IntPtr software,
            uint flags,
            IntPtr pFeatureLevels,
            uint featureLevels,
            uint sdkVersion,
            out IntPtr ppDevice,
            out int pFeatureLevel,
            out IntPtr ppImmediateContext
        );

        [StructLayout(LayoutKind.Sequential)]
        private struct DXGI_OUTDUPL_POINTER_POSITION {
            public int X;
            public int Y;
            public int Visible;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct DXGI_OUTDUPL_FRAME_INFO {
            public long LastPresentTime;
            public long LastMouseUpdateTime;
            public uint AccumulatedFrames;
            public int RectsCoalesced;
            public int ProtectedContentMaskedOut;
            public DXGI_OUTDUPL_POINTER_POSITION PointerPosition;
            public uint TotalMetadataBufferSize;
            public uint PointerShapeBufferSize;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct D3D11_TEXTURE2D_DESC {
            public uint Width;
            public uint Height;
            public uint MipLevels;
            public uint ArraySize;
            public int Format;
            public int SampleCount;
            public int SampleQuality;
            public int Usage;
            public uint BindFlags;
            public uint CPUAccessFlags;
            public uint MiscFlags;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct D3D11_MAPPED_SUBRESOURCE {
            public IntPtr pData;
            public uint RowPitch;
            public uint DepthPitch;
        }

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate int GetAdapterDelegate(IntPtr self, out IntPtr adapter);

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate int EnumOutputsDelegate(IntPtr self, uint outputIndex, out IntPtr output);

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate int DuplicateOutputDelegate(IntPtr self, IntPtr device, out IntPtr outputDuplication);

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate int AcquireNextFrameDelegate(IntPtr self, uint timeoutMs, out DXGI_OUTDUPL_FRAME_INFO frameInfo, out IntPtr desktopResource);

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate int ReleaseFrameDelegate(IntPtr self);

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate int CreateTexture2DDelegate(IntPtr self, ref D3D11_TEXTURE2D_DESC desc, IntPtr initialData, out IntPtr texture2D);

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate void GetTexture2DDescDelegate(IntPtr self, out D3D11_TEXTURE2D_DESC desc);

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate void CopyResourceDelegate(IntPtr self, IntPtr dstResource, IntPtr srcResource);

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate int MapDelegate(IntPtr self, IntPtr resource, uint subresource, uint mapType, uint mapFlags, out D3D11_MAPPED_SUBRESOURCE mapped);

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate void UnmapDelegate(IntPtr self, IntPtr resource, uint subresource);

        private static Guid IID_IDXGIDevice = new Guid("54ec77fa-1377-44e6-8c32-88fd5f44c84c");
        private static Guid IID_IDXGIOutput1 = new Guid("00cddea8-939b-4b83-a340-a685226666cc");
        private static Guid IID_ID3D11Texture2D = new Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c");

        private const int D3D_DRIVER_TYPE_HARDWARE = 1;
        private const uint D3D11_SDK_VERSION = 7;
        private const uint D3D11_CREATE_DEVICE_BGRA_SUPPORT = 0x20;
        private const int D3D11_USAGE_STAGING = 3;
        private const uint D3D11_CPU_ACCESS_READ = 0x20000;
        private const uint D3D11_MAP_READ = 1;
        private const int DXGI_ERROR_WAIT_TIMEOUT = unchecked((int)0x887A0027);
        private const int DXGI_ERROR_ACCESS_LOST = unchecked((int)0x887A0026);

        private IntPtr _device = IntPtr.Zero;
        private IntPtr _context = IntPtr.Zero;
        private IntPtr _duplication = IntPtr.Zero;
        private IntPtr _staging = IntPtr.Zero;
        private int _stagingW = 0;
        private int _stagingH = 0;
        private Bitmap _cachedFrame = null;
        private int _currentOutputIndex = -1;
        private DateTime _cooldownUntilUtc = DateTime.MinValue;
        private string _lastInitErr = null;
        private readonly object _lock = new object();

        private static T GetVTableDelegate<T>(IntPtr comPtr, int slot) where T : class {
            IntPtr vtable = Marshal.ReadIntPtr(comPtr);
            IntPtr fnPtr = Marshal.ReadIntPtr(vtable, slot * IntPtr.Size);
            return Marshal.GetDelegateForFunctionPointer(fnPtr, typeof(T)) as T;
        }

        private static void SafeRelease(ref IntPtr ptr) {
            if (ptr != IntPtr.Zero) {
                try { Marshal.Release(ptr); } catch {}
                ptr = IntPtr.Zero;
            }
        }

        private void ResetPipeline() {
            SafeRelease(ref _staging);
            SafeRelease(ref _duplication);
            SafeRelease(ref _context);
            SafeRelease(ref _device);
            _stagingW = 0;
            _stagingH = 0;
            if (_cachedFrame != null) {
                _cachedFrame.Dispose();
                _cachedFrame = null;
            }
            _currentOutputIndex = -1;
        }

        private bool EnsureInitialized(int outputIndex, out string error) {
            error = null;
            if (_duplication != IntPtr.Zero && _currentOutputIndex == outputIndex) {
                return true;
            }
            if (DateTime.UtcNow < _cooldownUntilUtc) {
                error = _lastInitErr ?? "DXGI cooldown active";
                return false;
            }
            ResetPipeline();

            IntPtr dxgiDevice = IntPtr.Zero;
            IntPtr dxgiAdapter = IntPtr.Zero;
            IntPtr dxgiOutput = IntPtr.Zero;
            IntPtr dxgiOutput1 = IntPtr.Zero;

            try {
                int featureLevel;
                int hr = D3D11CreateDevice(
                    IntPtr.Zero,
                    D3D_DRIVER_TYPE_HARDWARE,
                    IntPtr.Zero,
                    D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                    IntPtr.Zero,
                    0,
                    D3D11_SDK_VERSION,
                    out _device,
                    out featureLevel,
                    out _context
                );
                if (hr < 0 || _device == IntPtr.Zero || _context == IntPtr.Zero) {
                    error = "D3D11CreateDevice failed: 0x" + hr.ToString("X8");
                    ResetPipeline();
                    return false;
                }

                hr = Marshal.QueryInterface(_device, ref IID_IDXGIDevice, out dxgiDevice);
                if (hr < 0 || dxgiDevice == IntPtr.Zero) {
                    error = "QI IDXGIDevice failed: 0x" + hr.ToString("X8");
                    ResetPipeline();
                    return false;
                }

                var getAdapter = GetVTableDelegate<GetAdapterDelegate>(dxgiDevice, 7);
                hr = getAdapter(dxgiDevice, out dxgiAdapter);
                if (hr < 0 || dxgiAdapter == IntPtr.Zero) {
                    error = "GetAdapter failed: 0x" + hr.ToString("X8");
                    ResetPipeline();
                    return false;
                }

                var enumOutputs = GetVTableDelegate<EnumOutputsDelegate>(dxgiAdapter, 7);
                hr = enumOutputs(dxgiAdapter, (uint)outputIndex, out dxgiOutput);
                if (hr < 0 || dxgiOutput == IntPtr.Zero) {
                    error = "EnumOutputs(" + outputIndex + ") failed: 0x" + hr.ToString("X8");
                    ResetPipeline();
                    return false;
                }

                hr = Marshal.QueryInterface(dxgiOutput, ref IID_IDXGIOutput1, out dxgiOutput1);
                if (hr < 0 || dxgiOutput1 == IntPtr.Zero) {
                    error = "QI IDXGIOutput1 failed: 0x" + hr.ToString("X8");
                    ResetPipeline();
                    return false;
                }

                var dupOut = GetVTableDelegate<DuplicateOutputDelegate>(dxgiOutput1, 22);
                hr = dupOut(dxgiOutput1, _device, out _duplication);
                if (hr < 0 || _duplication == IntPtr.Zero) {
                    error = "DuplicateOutput failed: 0x" + hr.ToString("X8");
                    _lastInitErr = error;
                    _cooldownUntilUtc = DateTime.UtcNow.AddSeconds(30);
                    ResetPipeline();
                    return false;
                }

                _cooldownUntilUtc = DateTime.MinValue;
                _lastInitErr = null;
                _currentOutputIndex = outputIndex;
                return true;
            } catch (Exception ex) {
                error = ex.Message;
                ResetPipeline();
                return false;
            } finally {
                SafeRelease(ref dxgiOutput1);
                SafeRelease(ref dxgiOutput);
                SafeRelease(ref dxgiAdapter);
                SafeRelease(ref dxgiDevice);
            }
        }

        public Bitmap CaptureOutput(int outputIndex, int timeoutMs, out string error) {
            error = null;
            lock (_lock) {
                if (!EnsureInitialized(outputIndex, out error)) {
                    return null;
                }

                var acquire = GetVTableDelegate<AcquireNextFrameDelegate>(_duplication, 8);
                var releaseFrame = GetVTableDelegate<ReleaseFrameDelegate>(_duplication, 14);
                var copyRes = GetVTableDelegate<CopyResourceDelegate>(_context, 47);
                var mapFn = GetVTableDelegate<MapDelegate>(_context, 14);
                var unmapFn = GetVTableDelegate<UnmapDelegate>(_context, 15);

                // Try up to 3 quick attempts on cold warmup so first frame isn't empty
                int attempts = (_cachedFrame == null) ? 3 : 1;
                for (int a = 0; a < attempts; a++) {
                    IntPtr resource = IntPtr.Zero;
                    IntPtr tex2D = IntPtr.Zero;
                    DXGI_OUTDUPL_FRAME_INFO frameInfo;
                    int wait = (a == 0) ? timeoutMs : 80;
                    int hr = acquire(_duplication, (uint)wait, out frameInfo, out resource);

                    if (hr == DXGI_ERROR_ACCESS_LOST) {
                        ResetPipeline();
                        if (!EnsureInitialized(outputIndex, out error)) return null;
                        acquire = GetVTableDelegate<AcquireNextFrameDelegate>(_duplication, 8);
                        releaseFrame = GetVTableDelegate<ReleaseFrameDelegate>(_duplication, 14);
                        copyRes = GetVTableDelegate<CopyResourceDelegate>(_context, 47);
                        mapFn = GetVTableDelegate<MapDelegate>(_context, 14);
                        unmapFn = GetVTableDelegate<UnmapDelegate>(_context, 15);
                        continue;
                    }

                    if (hr == DXGI_ERROR_WAIT_TIMEOUT) {
                        if (_cachedFrame != null) {
                            return (Bitmap)_cachedFrame.Clone();
                        }
                        continue;
                    }

                    if (hr < 0 || resource == IntPtr.Zero) {
                        error = "AcquireNextFrame failed: 0x" + hr.ToString("X8");
                        SafeRelease(ref resource);
                        return _cachedFrame != null ? (Bitmap)_cachedFrame.Clone() : null;
                    }

                    try {
                        hr = Marshal.QueryInterface(resource, ref IID_ID3D11Texture2D, out tex2D);
                        if (hr < 0 || tex2D == IntPtr.Zero) {
                            error = "QI ID3D11Texture2D failed: 0x" + hr.ToString("X8");
                            return null;
                        }

                        var getDesc = GetVTableDelegate<GetTexture2DDescDelegate>(tex2D, 10);
                        D3D11_TEXTURE2D_DESC desc;
                        getDesc(tex2D, out desc);

                        int w = (int)desc.Width;
                        int h = (int)desc.Height;
                        if (w <= 0 || h <= 0) {
                            error = "Empty DXGI texture dimensions";
                            return null;
                        }

                        if (_staging == IntPtr.Zero || _stagingW != w || _stagingH != h) {
                            SafeRelease(ref _staging);
                            D3D11_TEXTURE2D_DESC stagingDesc = new D3D11_TEXTURE2D_DESC {
                                Width = (uint)w,
                                Height = (uint)h,
                                MipLevels = 1,
                                ArraySize = 1,
                                Format = desc.Format,
                                SampleCount = 1,
                                SampleQuality = 0,
                                Usage = D3D11_USAGE_STAGING,
                                BindFlags = 0,
                                CPUAccessFlags = D3D11_CPU_ACCESS_READ,
                                MiscFlags = 0
                            };
                            var createTex = GetVTableDelegate<CreateTexture2DDelegate>(_device, 5);
                            hr = createTex(_device, ref stagingDesc, IntPtr.Zero, out _staging);
                            if (hr < 0 || _staging == IntPtr.Zero) {
                                error = "CreateTexture2D staging failed: 0x" + hr.ToString("X8");
                                return null;
                            }
                            _stagingW = w;
                            _stagingH = h;
                        }

                        // If only pointer moved and desktop didn't present yet, still copy if we have no cached frame
                        if (frameInfo.LastPresentTime == 0 && _cachedFrame != null) {
                            return (Bitmap)_cachedFrame.Clone();
                        }

                        copyRes(_context, _staging, tex2D);

                        D3D11_MAPPED_SUBRESOURCE mapped;
                        hr = mapFn(_context, _staging, 0, D3D11_MAP_READ, 0, out mapped);
                        if (hr < 0) {
                            error = "Map staging failed: 0x" + hr.ToString("X8");
                            return null;
                        }

                        try {
                            Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb);
                            BitmapData bmpData = bmp.LockBits(
                                new Rectangle(0, 0, w, h),
                                ImageLockMode.WriteOnly,
                                PixelFormat.Format32bppRgb
                            );
                            try {
                                int rowBytes = w * 4;
                                int srcPitch = (int)mapped.RowPitch;
                                int dstPitch = bmpData.Stride;
                                byte[] rowBuf = new byte[rowBytes];
                                for (int y = 0; y < h; y++) {
                                    IntPtr srcRow = IntPtr.Add(mapped.pData, y * srcPitch);
                                    IntPtr dstRow = IntPtr.Add(bmpData.Scan0, y * dstPitch);
                                    Marshal.Copy(srcRow, rowBuf, 0, rowBytes);
                                    Marshal.Copy(rowBuf, 0, dstRow, rowBytes);
                                }
                            } finally {
                                bmp.UnlockBits(bmpData);
                            }

                            if (_cachedFrame != null) _cachedFrame.Dispose();
                            _cachedFrame = (Bitmap)bmp.Clone();
                            return bmp;
                        } finally {
                            unmapFn(_context, _staging, 0);
                        }
                    } finally {
                        SafeRelease(ref tex2D);
                        SafeRelease(ref resource);
                        try { releaseFrame(_duplication); } catch {}
                    }
                }

                if (_cachedFrame != null) return (Bitmap)_cachedFrame.Clone();
                error = "DXGI_ERROR_WAIT_TIMEOUT without cached frame";
                return null;
            }
        }

        public void Dispose() {
            lock (_lock) {
                ResetPipeline();
            }
        }
    }

    internal class LayeredHudForm : Form {
        protected override CreateParams CreateParams {
            get {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= NativeMethods.WS_EX_LAYERED
                            | NativeMethods.WS_EX_TRANSPARENT
                            | NativeMethods.WS_EX_TOPMOST
                            | NativeMethods.WS_EX_TOOLWINDOW
                            | NativeMethods.WS_EX_NOACTIVATE;
                return cp;
            }
        }

        protected override bool ShowWithoutActivation {
            get { return true; }
        }

        public LayeredHudForm() {
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            TopMost = true;
        }

        public void PushBitmap(Bitmap bmp, int x, int y) {
            if (!IsHandleCreated) return;
            IntPtr screenDc = NativeMethods.GetDC(IntPtr.Zero);
            IntPtr memDc = NativeMethods.CreateCompatibleDC(screenDc);
            IntPtr hBitmap = IntPtr.Zero;
            IntPtr oldBitmap = IntPtr.Zero;
            try {
                hBitmap = bmp.GetHbitmap(Color.FromArgb(0));
                oldBitmap = NativeMethods.SelectObject(memDc, hBitmap);
                NativeMethods.POINT dst = new NativeMethods.POINT { X = x, Y = y };
                NativeMethods.SIZE size = new NativeMethods.SIZE { cx = bmp.Width, cy = bmp.Height };
                NativeMethods.POINT src = new NativeMethods.POINT { X = 0, Y = 0 };
                NativeMethods.BLENDFUNCTION blend = new NativeMethods.BLENDFUNCTION {
                    BlendOp = NativeMethods.AC_SRC_OVER,
                    BlendFlags = 0,
                    SourceConstantAlpha = 255,
                    AlphaFormat = NativeMethods.AC_SRC_ALPHA
                };
                NativeMethods.UpdateLayeredWindow(Handle, screenDc, ref dst, ref size, memDc, ref src, 0, ref blend, NativeMethods.ULW_ALPHA);
            } finally {
                if (oldBitmap != IntPtr.Zero) NativeMethods.SelectObject(memDc, oldBitmap);
                if (hBitmap != IntPtr.Zero) NativeMethods.DeleteObject(hBitmap);
                NativeMethods.DeleteDC(memDc);
                NativeMethods.ReleaseDC(IntPtr.Zero, screenDc);
            }
        }
    }

    internal sealed class HotkeySinkForm : LayeredHudForm {
        private readonly Action _onAbortHotkey;

        public HotkeySinkForm(Action onAbortHotkey) {
            _onAbortHotkey = onAbortHotkey;
        }

        protected override void WndProc(ref Message m) {
            if (m.Msg == NativeMethods.WM_HOTKEY && _onAbortHotkey != null) {
                _onAbortHotkey();
            }
            base.WndProc(ref m);
        }
    }

    internal sealed class OverlayManager : IDisposable {
        private const int HOTKEY_ABORT_BACKSPACE = 9001;
        private const int HOTKEY_ABORT_PAUSE = 9002;
        private const int PILL_W = 480;
        private const int PILL_H = 44;
        private const int CURSOR_W = 128;
        private const int CURSOR_H = 128;

        private Thread _uiThread;
        private readonly ManualResetEventSlim _ready = new ManualResetEventSlim(false);
        private HotkeySinkForm _pillForm;
        private LayeredHudForm _cursorForm;
        private System.Windows.Forms.Timer _animTimer;
        private ApplicationContext _appCtx;

        private volatile bool _enabled = true;
        private volatile bool _abortRequested = false;
        private string _statusText = "Antigravity operando";
        private DateTime _lastActivityUtc = DateTime.MinValue;
        private DateTime _pillHideAfterUtc = DateTime.MinValue;
        private bool _pillVisible = false;
        private bool _cursorVisible = false;

        private double _curX = 0;
        private double _curY = 0;
        private double _targetX = 0;
        private double _targetY = 0;
        private DateTime _rippleStartUtc = DateTime.MinValue;
        private string _rippleColor = "cyan";
        private readonly object _stateLock = new object();

        public bool Enabled {
            get { return _enabled; }
            set {
                _enabled = value;
                if (!value) {
                    BeginInvokeUi(() => {
                        HidePill();
                        HideCursor();
                    });
                }
            }
        }

        public bool AbortRequested {
            get { return _abortRequested; }
        }

        public void ClearAbort() {
            _abortRequested = false;
        }

        public void TriggerAbort() {
            _abortRequested = true;
            ShowBanner("Detenido por usuario (Ctrl+Shift+Backspace)", 2200);
        }

        private IntPtr _targetDesktop = IntPtr.Zero;

        public void Start(IntPtr targetDesktop) {
            _targetDesktop = targetDesktop;
            _uiThread = new Thread(RunUiLoop);
            _uiThread.IsBackground = true;
            _uiThread.SetApartmentState(ApartmentState.STA);
            _uiThread.Start();
            _ready.Wait(3000);
        }

        private void RunUiLoop() {
            if (_targetDesktop != IntPtr.Zero) {
                try { NativeMethods.SetThreadDesktop(_targetDesktop); } catch {}
            }
            _pillForm = new HotkeySinkForm(TriggerAbort);
            _pillForm.Size = new Size(PILL_W, PILL_H);
            _pillForm.CreateControl();
            IntPtr pillHandle = _pillForm.Handle;
            NativeMethods.SetWindowDisplayAffinity(pillHandle, NativeMethods.WDA_EXCLUDEFROMCAPTURE);
            NativeMethods.RegisterHotKey(pillHandle, HOTKEY_ABORT_BACKSPACE, NativeMethods.MOD_CONTROL | NativeMethods.MOD_SHIFT | NativeMethods.MOD_NOREPEAT, 0x08); // Ctrl+Shift+Backspace
            NativeMethods.RegisterHotKey(pillHandle, HOTKEY_ABORT_PAUSE, NativeMethods.MOD_NOREPEAT, 0x13); // Pause

            _cursorForm = new LayeredHudForm();
            _cursorForm.Size = new Size(CURSOR_W, CURSOR_H);
            _cursorForm.CreateControl();
            NativeMethods.SetWindowDisplayAffinity(_cursorForm.Handle, NativeMethods.WDA_EXCLUDEFROMCAPTURE);

            _animTimer = new System.Windows.Forms.Timer();
            _animTimer.Interval = 16;
            _animTimer.Tick += OnAnimTick;

            _appCtx = new ApplicationContext();
            _ready.Set();
            Application.Run(_appCtx);

            try {
                NativeMethods.UnregisterHotKey(pillHandle, HOTKEY_ABORT_BACKSPACE);
                NativeMethods.UnregisterHotKey(pillHandle, HOTKEY_ABORT_PAUSE);
            } catch {}
            _animTimer.Dispose();
            _cursorForm.Dispose();
            _pillForm.Dispose();
        }

        private void BeginInvokeUi(Action a) {
            if (_pillForm == null || !_pillForm.IsHandleCreated || _pillForm.IsDisposed) return;
            try {
                _pillForm.BeginInvoke(a);
            } catch {}
        }

        public void ShowBanner(string text, int durationMs = 3500) {
            lock (_stateLock) {
                _statusText = string.IsNullOrEmpty(text) ? "Antigravity operando" : text;
                _lastActivityUtc = DateTime.UtcNow;
                _pillHideAfterUtc = DateTime.UtcNow.AddMilliseconds(durationMs);
            }
            if (!_enabled) return;
            BeginInvokeUi(RenderPill);
        }

        public void MoveCursorVisual(int x, int y, string status = null) {
            lock (_stateLock) {
                if (!_cursorVisible) {
                    _curX = x;
                    _curY = y;
                }
                _targetX = x;
                _targetY = y;
                _lastActivityUtc = DateTime.UtcNow;
                if (!string.IsNullOrEmpty(status)) {
                    _statusText = status;
                    _pillHideAfterUtc = DateTime.UtcNow.AddMilliseconds(3500);
                }
            }
            if (!_enabled) return;
            BeginInvokeUi(() => {
                if (!string.IsNullOrEmpty(status)) RenderPill();
                EnsureCursorShown();
            });
        }

        public void TriggerClickRipple(int x, int y, string button = "left", string status = null) {
            lock (_stateLock) {
                _curX = x;
                _curY = y;
                _targetX = x;
                _targetY = y;
                _rippleStartUtc = DateTime.UtcNow;
                _rippleColor = (button == "right") ? "amber" : "cyan";
                _lastActivityUtc = DateTime.UtcNow;
                _pillHideAfterUtc = DateTime.UtcNow.AddMilliseconds(3500);
                if (!string.IsNullOrEmpty(status)) _statusText = status;
            }
            if (!_enabled) return;
            BeginInvokeUi(() => {
                RenderPill();
                EnsureCursorShown();
            });
        }

        private void EnsureCursorShown() {
            if (_animTimer != null && !_animTimer.Enabled) _animTimer.Start();
            if (!_cursorVisible && _cursorForm != null && !_cursorForm.IsDisposed) {
                NativeMethods.ShowWindow(_cursorForm.Handle, NativeMethods.SW_SHOWNOACTIVATE);
                NativeMethods.SetWindowPos(_cursorForm.Handle, NativeMethods.HWND_TOPMOST, 0, 0, 0, 0, NativeMethods.SWP_NOMOVE | NativeMethods.SWP_NOSIZE | NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_SHOWWINDOW);
                _cursorVisible = true;
            }
        }

        private void HidePill() {
            if (_pillVisible && _pillForm != null && !_pillForm.IsDisposed) {
                _pillForm.Hide();
                _pillVisible = false;
            }
        }

        private void HideCursor() {
            if (_cursorVisible && _cursorForm != null && !_cursorForm.IsDisposed) {
                _cursorForm.Hide();
                _cursorVisible = false;
            }
        }

        private void RenderPill() {
            if (!_enabled || _pillForm == null || _pillForm.IsDisposed) return;
            string text;
            bool aborted;
            lock (_stateLock) {
                text = _statusText;
                aborted = _abortRequested;
            }

            Rectangle screenBounds = Screen.PrimaryScreen.Bounds;
            int px = screenBounds.X + (screenBounds.Width - PILL_W) / 2;
            int py = screenBounds.Y + 14;

            using (Bitmap bmp = new Bitmap(PILL_W, PILL_H, PixelFormat.Format32bppPArgb))
            using (Graphics g = Graphics.FromImage(bmp)) {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
                g.Clear(Color.Transparent);

                RectangleF rect = new RectangleF(2, 2, PILL_W - 4, PILL_H - 4);
                using (GraphicsPath path = RoundedRect(rect, 19)) {
                    using (SolidBrush bg = new SolidBrush(Color.FromArgb(228, 15, 23, 42))) {
                        g.FillPath(bg, path);
                    }
                    Color borderCol = aborted ? Color.FromArgb(240, 248, 113, 113) : Color.FromArgb(220, 56, 189, 248);
                    using (Pen border = new Pen(borderCol, 1.8f)) {
                        g.DrawPath(border, path);
                    }
                }

                // Glowing Antigravity delta dot
                Color dotCol = aborted ? Color.FromArgb(255, 248, 113, 113) : Color.FromArgb(255, 34, 211, 238);
                using (SolidBrush dotGlow = new SolidBrush(Color.FromArgb(70, dotCol))) {
                    g.FillEllipse(dotGlow, 14, 10, 24, 24);
                }
                using (SolidBrush dot = new SolidBrush(dotCol)) {
                    g.FillEllipse(dot, 20, 16, 12, 12);
                }

                using (Font mainFont = new Font("Segoe UI Semibold", 9.5f, FontStyle.Regular, GraphicsUnit.Point))
                using (Font hintFont = new Font("Segoe UI", 8.0f, FontStyle.Regular, GraphicsUnit.Point))
                using (SolidBrush textBrush = new SolidBrush(Color.FromArgb(248, 250, 252)))
                using (SolidBrush hintBrush = new SolidBrush(Color.FromArgb(148, 163, 184))) {
                    string clipped = text.Length > 34 ? text.Substring(0, 31) + "..." : text;
                    g.DrawString(clipped, mainFont, textBrush, new PointF(42, 12));
                    string hint = "Ctrl+Shift+Backspace detener";
                    SizeF hintSize = g.MeasureString(hint, hintFont);
                    g.DrawString(hint, hintFont, hintBrush, new PointF(PILL_W - hintSize.Width - 16, 14));
                }

                if (!_pillVisible) {
                    NativeMethods.ShowWindow(_pillForm.Handle, NativeMethods.SW_SHOWNOACTIVATE);
                    _pillVisible = true;
                }
                if (_animTimer != null && !_animTimer.Enabled) _animTimer.Start();
                NativeMethods.SetWindowPos(_pillForm.Handle, NativeMethods.HWND_TOPMOST, px, py, PILL_W, PILL_H, NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_SHOWWINDOW);
                _pillForm.PushBitmap(bmp, px, py);
            }
        }

        private void OnAnimTick(object sender, EventArgs e) {
            if (!_enabled) return;
            DateTime now = DateTime.UtcNow;

            double cx, cy, tx, ty;
            DateTime rippleStart;
            DateTime pillHideAfter;
            DateTime lastAct;
            string rColor;
            lock (_stateLock) {
                _curX += (_targetX - _curX) * 0.42;
                _curY += (_targetY - _curY) * 0.42;
                cx = _curX;
                cy = _curY;
                tx = _targetX;
                ty = _targetY;
                rippleStart = _rippleStartUtc;
                pillHideAfter = _pillHideAfterUtc;
                lastAct = _lastActivityUtc;
                rColor = _rippleColor;
            }

            if (_pillVisible && now > pillHideAfter) {
                HidePill();
            }

            double msSinceAct = (now - lastAct).TotalMilliseconds;
            double msSinceRipple = (now - rippleStart).TotalMilliseconds;
            bool rippleActive = msSinceRipple >= 0 && msSinceRipple < 520;

            if (_cursorVisible && msSinceAct > 2200 && !rippleActive) {
                HideCursor();
            }

            if (!_pillVisible && !_cursorVisible) {
                if (_animTimer != null && _animTimer.Enabled) _animTimer.Stop();
                return;
            }

            if (!_cursorVisible) return;

            int winX = (int)Math.Round(cx) - CURSOR_W / 2;
            int winY = (int)Math.Round(cy) - CURSOR_H / 2;

            using (Bitmap bmp = new Bitmap(CURSOR_W, CURSOR_H, PixelFormat.Format32bppPArgb))
            using (Graphics g = Graphics.FromImage(bmp)) {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.Transparent);

                int center = CURSOR_W / 2;

                if (rippleActive) {
                    float t = (float)(msSinceRipple / 520.0);
                    float radius = 8f + t * 38f;
                    int alpha = (int)((1f - t) * 220f);
                    Color ringColor = (rColor == "amber")
                        ? Color.FromArgb(alpha, 251, 191, 36)
                        : Color.FromArgb(alpha, 56, 189, 248);
                    using (Pen ringPen = new Pen(ringColor, 3.2f - t * 1.6f)) {
                        g.DrawEllipse(ringPen, center - radius, center - radius, radius * 2f, radius * 2f);
                    }
                    if (t < 0.5f) {
                        int fillAlpha = (int)((0.5f - t) * 140f);
                        using (SolidBrush flash = new SolidBrush(Color.FromArgb(fillAlpha, 34, 211, 238))) {
                            g.FillEllipse(flash, center - 12, center - 12, 24, 24);
                        }
                    }
                }

                // Crisp vector Antigravity cursor tip anchored at center
                PointF[] arrow = new PointF[] {
                    new PointF(center, center),
                    new PointF(center + 20, center + 10),
                    new PointF(center + 11, center + 13),
                    new PointF(center + 8, center + 22)
                };
                using (SolidBrush shadow = new SolidBrush(Color.FromArgb(90, 15, 23, 42))) {
                    PointF[] sh = new PointF[4];
                    for (int i = 0; i < 4; i++) sh[i] = new PointF(arrow[i].X + 2, arrow[i].Y + 2);
                    g.FillPolygon(shadow, sh);
                }
                using (SolidBrush fill = new SolidBrush(Color.FromArgb(245, 56, 189, 248))) {
                    g.FillPolygon(fill, arrow);
                }
                using (Pen outline = new Pen(Color.FromArgb(255, 248, 250, 252), 1.8f)) {
                    g.DrawPolygon(outline, arrow);
                }

                _cursorForm.PushBitmap(bmp, winX, winY);
            }
        }

        private static GraphicsPath RoundedRect(RectangleF bounds, float radius) {
            float d = radius * 2f;
            GraphicsPath path = new GraphicsPath();
            path.AddArc(bounds.X, bounds.Y, d, d, 180, 90);
            path.AddArc(bounds.Right - d, bounds.Y, d, d, 270, 90);
            path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0, 90);
            path.AddArc(bounds.X, bounds.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        public void Dispose() {
            try {
                if (_appCtx != null) {
                    BeginInvokeUi(() => _appCtx.ExitThread());
                }
            } catch {}
        }
    }

    internal static class InputEngine {
        private static readonly HashSet<ushort> _heldVks = new HashSet<ushort>();
        private static readonly HashSet<string> _heldMouse = new HashSet<string>();
        private static readonly object _inputLock = new object();

        public static void ReleaseAllHeld() {
            lock (_inputLock) {
                foreach (string btn in new List<string>(_heldMouse)) {
                    MouseButtonUp(btn);
                }
                _heldMouse.Clear();

                foreach (ushort vk in new List<ushort>(_heldVks)) {
                    SendSingleKey(vk, true);
                }
                _heldVks.Clear();
            }
        }

        public static void FocusWindow(IntPtr hWnd) {
            if (hWnd == IntPtr.Zero || !NativeMethods.IsWindow(hWnd)) return;
            if (NativeMethods.IsIconic(hWnd)) {
                NativeMethods.ShowWindow(hWnd, NativeMethods.SW_RESTORE);
            }

            IntPtr fg = NativeMethods.GetForegroundWindow();
            uint fgPid;
            uint fgThread = (fg != IntPtr.Zero) ? NativeMethods.GetWindowThreadProcessId(fg, out fgPid) : 0;
            uint curThread = NativeMethods.GetCurrentThreadId();
            bool attached = false;
            if (fgThread != 0 && fgThread != curThread) {
                attached = NativeMethods.AttachThreadInput(curThread, fgThread, true);
            }
            try {
                NativeMethods.BringWindowToTop(hWnd);
                NativeMethods.SetForegroundWindow(hWnd);
            } finally {
                if (attached) {
                    NativeMethods.AttachThreadInput(curThread, fgThread, false);
                }
            }
            Thread.Sleep(80);
        }

        public static void MouseMoveSmooth(int targetX, int targetY, OverlayManager overlay, int steps = 8) {
            NativeMethods.POINT cur;
            NativeMethods.GetCursorPos(out cur);
            int sx = cur.X;
            int sy = cur.Y;
            if (Math.Abs(targetX - sx) <= 2 && Math.Abs(targetY - sy) <= 2) {
                NativeMethods.SetCursorPos(targetX, targetY);
                if (overlay != null) overlay.MoveCursorVisual(targetX, targetY);
                return;
            }
            for (int i = 1; i <= steps; i++) {
                int nx = sx + (targetX - sx) * i / steps;
                int ny = sy + (targetY - sy) * i / steps;
                NativeMethods.SetCursorPos(nx, ny);
                if (overlay != null && (i == steps || i % 2 == 0)) {
                    overlay.MoveCursorVisual(nx, ny);
                }
                Thread.Sleep(8);
            }
        }

        public static void MouseMoveRelative(int dx, int dy, int steps = 1) {
            if (steps < 1) steps = 1;
            int sentX = 0;
            int sentY = 0;
            for (int i = 1; i <= steps; i++) {
                int targetCumX = dx * i / steps;
                int targetCumY = dy * i / steps;
                int stepX = targetCumX - sentX;
                int stepY = targetCumY - sentY;
                sentX = targetCumX;
                sentY = targetCumY;
                if (stepX == 0 && stepY == 0) continue;
                NativeMethods.INPUT[] inp = new NativeMethods.INPUT[1];
                inp[0].type = NativeMethods.INPUT_MOUSE;
                inp[0].mkhi.mi.dx = stepX;
                inp[0].mkhi.mi.dy = stepY;
                inp[0].mkhi.mi.dwFlags = NativeMethods.MOUSEEVENTF_MOVE;
                NativeMethods.SendInput(1, inp, Marshal.SizeOf(typeof(NativeMethods.INPUT)));
                if (steps > 1) Thread.Sleep(8);
            }
        }

        public static void MouseClick(string button, int count, int? x, int? y, OverlayManager overlay) {
            if (x.HasValue && y.HasValue) {
                MouseMoveSmooth(x.Value, y.Value, overlay, 6);
                Thread.Sleep(20);
            }
            NativeMethods.POINT pt;
            NativeMethods.GetCursorPos(out pt);
            if (overlay != null) overlay.TriggerClickRipple(pt.X, pt.Y, button);

            uint downFlag = NativeMethods.MOUSEEVENTF_LEFTDOWN;
            uint upFlag = NativeMethods.MOUSEEVENTF_LEFTUP;
            if (button == "right" || button == "r") {
                downFlag = NativeMethods.MOUSEEVENTF_RIGHTDOWN;
                upFlag = NativeMethods.MOUSEEVENTF_RIGHTUP;
            } else if (button == "middle" || button == "m") {
                downFlag = NativeMethods.MOUSEEVENTF_MIDDLEDOWN;
                upFlag = NativeMethods.MOUSEEVENTF_MIDDLEUP;
            }

            for (int i = 0; i < count; i++) {
                NativeMethods.INPUT[] inp = new NativeMethods.INPUT[2];
                inp[0].type = NativeMethods.INPUT_MOUSE;
                inp[0].mkhi.mi.dwFlags = downFlag;
                inp[1].type = NativeMethods.INPUT_MOUSE;
                inp[1].mkhi.mi.dwFlags = upFlag;
                NativeMethods.SendInput(2, inp, Marshal.SizeOf(typeof(NativeMethods.INPUT)));
                if (i < count - 1) Thread.Sleep(70);
            }
        }

        private static void MouseButtonUp(string button) {
            uint upFlag = NativeMethods.MOUSEEVENTF_LEFTUP;
            if (button == "right") upFlag = NativeMethods.MOUSEEVENTF_RIGHTUP;
            else if (button == "middle") upFlag = NativeMethods.MOUSEEVENTF_MIDDLEUP;
            NativeMethods.INPUT[] inp = new NativeMethods.INPUT[1];
            inp[0].type = NativeMethods.INPUT_MOUSE;
            inp[0].mkhi.mi.dwFlags = upFlag;
            NativeMethods.SendInput(1, inp, Marshal.SizeOf(typeof(NativeMethods.INPUT)));
        }

        public static void MouseDrag(int x1, int y1, int x2, int y2, OverlayManager overlay) {
            MouseMoveSmooth(x1, y1, overlay, 6);
            Thread.Sleep(30);
            lock (_inputLock) { _heldMouse.Add("left"); }
            NativeMethods.INPUT[] down = new NativeMethods.INPUT[1];
            down[0].type = NativeMethods.INPUT_MOUSE;
            down[0].mkhi.mi.dwFlags = NativeMethods.MOUSEEVENTF_LEFTDOWN;
            NativeMethods.SendInput(1, down, Marshal.SizeOf(typeof(NativeMethods.INPUT)));
            Thread.Sleep(30);

            MouseMoveSmooth(x2, y2, overlay, 16);
            Thread.Sleep(30);

            NativeMethods.INPUT[] up = new NativeMethods.INPUT[1];
            up[0].type = NativeMethods.INPUT_MOUSE;
            up[0].mkhi.mi.dwFlags = NativeMethods.MOUSEEVENTF_LEFTUP;
            NativeMethods.SendInput(1, up, Marshal.SizeOf(typeof(NativeMethods.INPUT)));
            lock (_inputLock) { _heldMouse.Remove("left"); }
        }

        public static void MouseScroll(int delta, int dx, int? x, int? y, OverlayManager overlay) {
            if (x.HasValue && y.HasValue) {
                MouseMoveSmooth(x.Value, y.Value, overlay, 5);
                Thread.Sleep(20);
            }
            List<NativeMethods.INPUT> list = new List<NativeMethods.INPUT>();
            if (delta != 0) {
                NativeMethods.INPUT v = new NativeMethods.INPUT();
                v.type = NativeMethods.INPUT_MOUSE;
                v.mkhi.mi.dwFlags = NativeMethods.MOUSEEVENTF_WHEEL;
                v.mkhi.mi.mouseData = (uint)delta;
                list.Add(v);
            }
            if (dx != 0) {
                NativeMethods.INPUT h = new NativeMethods.INPUT();
                h.type = NativeMethods.INPUT_MOUSE;
                h.mkhi.mi.dwFlags = NativeMethods.MOUSEEVENTF_HWHEEL;
                h.mkhi.mi.mouseData = (uint)dx;
                list.Add(h);
            }
            if (list.Count > 0) {
                NativeMethods.SendInput((uint)list.Count, list.ToArray(), Marshal.SizeOf(typeof(NativeMethods.INPUT)));
            }
        }

        private static void SendSingleKey(ushort vk, bool keyUp) {
            IntPtr hkl = NativeMethods.GetKeyboardLayout(0);
            uint vscEx = NativeMethods.MapVirtualKeyEx((uint)vk, NativeMethods.MAPVK_VK_TO_VSC_EX, hkl);
            ushort scan = (ushort)(vscEx & 0xFF);
            bool isExtended = (vscEx & 0xFF00) == 0xE000 || (vscEx & 0xFF00) == 0xE100 || IsExtendedFallback(vk);

            NativeMethods.INPUT inp = new NativeMethods.INPUT();
            inp.type = NativeMethods.INPUT_KEYBOARD;
            inp.mkhi.ki.wVk = vk;
            inp.mkhi.ki.wScan = scan;
            uint flags = 0;
            if (scan != 0 && vk != 0x5B && vk != 0x5C) {
                // Passing KEYEVENTF_SCANCODE makes DirectInput/DirectX games (Cyberpunk 2077, GTA V) register keys reliably
                flags |= NativeMethods.KEYEVENTF_SCANCODE;
                inp.mkhi.ki.wVk = 0;
            }
            if (isExtended) flags |= NativeMethods.KEYEVENTF_EXTENDEDKEY;
            if (keyUp) flags |= NativeMethods.KEYEVENTF_KEYUP;
            inp.mkhi.ki.dwFlags = flags;
            NativeMethods.SendInput(1, new NativeMethods.INPUT[] { inp }, Marshal.SizeOf(typeof(NativeMethods.INPUT)));
        }

        private static bool IsExtendedFallback(ushort vk) {
            switch (vk) {
                case 0x21: case 0x22: case 0x23: case 0x24:
                case 0x25: case 0x26: case 0x27: case 0x28:
                case 0x2D: case 0x2E:
                case 0x5B: case 0x5C: case 0x5D:
                case 0xA3: case 0xA5:
                    return true;
                default:
                    return false;
            }
        }

        public static void SendKeyChord(string rawChord, int holdMs, OverlayManager overlay) {
            string[] parts = rawChord.Split('+');
            List<ushort> vks = new List<ushort>();
            foreach (string part in parts) {
                ushort vk = ParseVk(part.Trim().ToLowerInvariant());
                if (vk != 0) vks.Add(vk);
            }
            if (vks.Count == 0) throw new ArgumentException("No valid keys in: " + rawChord);
            if (holdMs < 20) holdMs = 50;

            // For shell modifier chords like Ctrl+S, Win+R, Alt+Tab, use VK mode if mixed with Win/Alt/Ctrl so keyboard layout chords always resolve cleanly
            bool isMultiModifierShellChord = vks.Count > 1 && (vks.Contains(0x5B) || vks.Contains(0x5C) || vks.Contains(0x11) || vks.Contains(0x12));

            lock (_inputLock) {
                foreach (ushort vk in vks) {
                    if (isMultiModifierShellChord) {
                        SendSingleVkKey(vk, false);
                    } else {
                        SendSingleKey(vk, false);
                    }
                    _heldVks.Add(vk);
                }
            }

            // Sleep in small slices so abort hotkey cancels held keys immediately
            int elapsed = 0;
            while (elapsed < holdMs) {
                if (overlay != null && overlay.AbortRequested) break;
                int slice = Math.Min(25, holdMs - elapsed);
                Thread.Sleep(slice);
                elapsed += slice;
            }

            lock (_inputLock) {
                for (int i = vks.Count - 1; i >= 0; i--) {
                    ushort vk = vks[i];
                    if (isMultiModifierShellChord) {
                        SendSingleVkKey(vk, true);
                    } else {
                        SendSingleKey(vk, true);
                    }
                    _heldVks.Remove(vk);
                }
            }
        }

        private static void SendSingleVkKey(ushort vk, bool keyUp) {
            IntPtr hkl = NativeMethods.GetKeyboardLayout(0);
            uint vscEx = NativeMethods.MapVirtualKeyEx((uint)vk, NativeMethods.MAPVK_VK_TO_VSC_EX, hkl);
            ushort scan = (ushort)(vscEx & 0xFF);
            bool isExtended = (vscEx & 0xFF00) == 0xE000 || IsExtendedFallback(vk);
            NativeMethods.INPUT inp = new NativeMethods.INPUT();
            inp.type = NativeMethods.INPUT_KEYBOARD;
            inp.mkhi.ki.wVk = vk;
            inp.mkhi.ki.wScan = scan;
            uint flags = 0;
            if (isExtended) flags |= NativeMethods.KEYEVENTF_EXTENDEDKEY;
            if (keyUp) flags |= NativeMethods.KEYEVENTF_KEYUP;
            inp.mkhi.ki.dwFlags = flags;
            NativeMethods.SendInput(1, new NativeMethods.INPUT[] { inp }, Marshal.SizeOf(typeof(NativeMethods.INPUT)));
        }

        public static void TypeText(string text, int delayMs = 0) {
            if (string.IsNullOrEmpty(text)) return;
            if (delayMs <= 0) {
                List<NativeMethods.INPUT> inputs = new List<NativeMethods.INPUT>(text.Length * 2);
                foreach (char c in text) {
                    if (c == '\r') continue;
                    if (c == '\n') {
                        SendKeyChord("Enter", 30, null);
                        continue;
                    }
                    NativeMethods.INPUT down = new NativeMethods.INPUT();
                    down.type = NativeMethods.INPUT_KEYBOARD;
                    down.mkhi.ki.wScan = (ushort)c;
                    down.mkhi.ki.dwFlags = NativeMethods.KEYEVENTF_UNICODE;
                    inputs.Add(down);

                    NativeMethods.INPUT up = new NativeMethods.INPUT();
                    up.type = NativeMethods.INPUT_KEYBOARD;
                    up.mkhi.ki.wScan = (ushort)c;
                    up.mkhi.ki.dwFlags = NativeMethods.KEYEVENTF_UNICODE | NativeMethods.KEYEVENTF_KEYUP;
                    inputs.Add(up);
                }
                if (inputs.Count > 0) {
                    NativeMethods.SendInput((uint)inputs.Count, inputs.ToArray(), Marshal.SizeOf(typeof(NativeMethods.INPUT)));
                }
            } else {
                foreach (char c in text) {
                    if (c == '\r') continue;
                    if (c == '\n') {
                        SendKeyChord("Enter", 30, null);
                        continue;
                    }
                    NativeMethods.INPUT[] pair = new NativeMethods.INPUT[2];
                    pair[0].type = NativeMethods.INPUT_KEYBOARD;
                    pair[0].mkhi.ki.wScan = (ushort)c;
                    pair[0].mkhi.ki.dwFlags = NativeMethods.KEYEVENTF_UNICODE;
                    pair[1].type = NativeMethods.INPUT_KEYBOARD;
                    pair[1].mkhi.ki.wScan = (ushort)c;
                    pair[1].mkhi.ki.dwFlags = NativeMethods.KEYEVENTF_UNICODE | NativeMethods.KEYEVENTF_KEYUP;
                    NativeMethods.SendInput(2, pair, Marshal.SizeOf(typeof(NativeMethods.INPUT)));
                    Thread.Sleep(delayMs);
                }
            }
        }

        public static ushort ParseVk(string key) {
            switch (key) {
                case "enter": case "return": return 0x0D;
                case "esc": case "escape": return 0x1B;
                case "space": return 0x20;
                case "tab": return 0x09;
                case "backspace": case "back": return 0x08;
                case "delete": case "del": return 0x2E;
                case "insert": case "ins": return 0x2D;
                case "home": return 0x24;
                case "end": return 0x23;
                case "pageup": case "pgup": return 0x21;
                case "pagedown": case "pgdn": return 0x22;
                case "up": return 0x26;
                case "down": return 0x28;
                case "left": return 0x25;
                case "right": return 0x27;
                case "ctrl": case "control": case "lctrl": return 0x11;
                case "rctrl": return 0xA3;
                case "shift": case "lshift": return 0x10;
                case "rshift": return 0xA1;
                case "alt": case "menu": case "lalt": return 0x12;
                case "ralt": return 0xA5;
                case "win": case "windows": case "super": case "lwin": return 0x5B;
                case "rwin": return 0x5C;
                case "capslock": case "caps": return 0x14;
                case "printscreen": case "prtsc": return 0x2C;
                case "f1": return 0x70; case "f2": return 0x71; case "f3": return 0x72; case "f4": return 0x73;
                case "f5": return 0x74; case "f6": return 0x75; case "f7": return 0x76; case "f8": return 0x77;
                case "f9": return 0x78; case "f10": return 0x79; case "f11": return 0x7A; case "f12": return 0x7B;
                default:
                    if (key.Length == 1) {
                        char c = key[0];
                        if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) {
                            return (ushort)char.ToUpperInvariant(c);
                        }
                        short vk = NativeMethods.VkKeyScanEx(c, NativeMethods.GetKeyboardLayout(0));
                        if (vk != -1) return (ushort)(vk & 0xFF);
                    }
                    return 0;
            }
        }
    }

    internal static class UiAutomationEngine {
        private static readonly HashSet<string> InteractiveTypes = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            "Button", "Edit", "CheckBox", "RadioButton", "ComboBox", "MenuItem",
            "TabItem", "ListItem", "TreeItem", "Hyperlink", "Slider", "SplitButton",
            "MenuBar", "ToolBar", "Document", "Custom"
        };

        private sealed class ElementRecord {
            public AutomationElement Element;
            public Dictionary<string, object> Info;
        }

        private static readonly object _treeConfigLock = new object();
        private static readonly Dictionary<long, int[]> _lastTreeConfig = new Dictionary<long, int[]>();

        private static IntPtr ResolveTargetHwnd(IntPtr hwnd) {
            return hwnd == IntPtr.Zero ? NativeMethods.GetForegroundWindow() : hwnd;
        }

        private static void RememberTreeConfig(IntPtr hwnd, int maxDepth, int maxItems) {
            long key = (long)hwnd;
            if (key == 0) return;
            lock (_treeConfigLock) {
                _lastTreeConfig[key] = new int[] { maxDepth, maxItems };
            }
        }

        private static void GetActionSearchLimits(IntPtr hwnd, int? requestedDepth, int? requestedItems, out int maxDepth, out int maxItems) {
            int rememberedDepth = 0;
            int rememberedItems = 0;
            long key = (long)hwnd;
            if (key != 0) {
                lock (_treeConfigLock) {
                    int[] cfg;
                    if (_lastTreeConfig.TryGetValue(key, out cfg) && cfg != null && cfg.Length >= 2) {
                        rememberedDepth = cfg[0];
                        rememberedItems = cfg[1];
                    }
                }
            }
            maxDepth = requestedDepth.HasValue ? Math.Max(1, requestedDepth.Value) : Math.Max(12, rememberedDepth);
            maxItems = requestedItems.HasValue ? Math.Max(1, requestedItems.Value) : Math.Max(400, rememberedItems);
        }

        private static List<ElementRecord> CollectElements(IntPtr hwnd, int maxDepth, int maxItems) {
            hwnd = ResolveTargetHwnd(hwnd);
            if (hwnd == IntPtr.Zero || !NativeMethods.IsWindow(hwnd)) {
                throw new Exception("Target window not found");
            }
            AutomationElement root = AutomationElement.FromHandle(hwnd);
            if (root == null) throw new Exception("Unable to attach UI Automation to window");

            List<ElementRecord> results = new List<ElementRecord>();
            TreeWalker walker = TreeWalker.ControlViewWalker;
            Queue<KeyValuePair<AutomationElement, int>> queue = new Queue<KeyValuePair<AutomationElement, int>>();
            queue.Enqueue(new KeyValuePair<AutomationElement, int>(root, 0));

            int visitLimit = Math.Max(1200, maxItems * 6);
            int visited = 0;
            while (queue.Count > 0 && results.Count < maxItems && visited < visitLimit) {
                var item = queue.Dequeue();
                AutomationElement el = item.Key;
                int depth = item.Value;
                visited++;

                try {
                    var cur = el.Current;
                    string typeName = cur.ControlType != null ? cur.ControlType.ProgrammaticName.Replace("ControlType.", "") : "";
                    string name = (cur.Name ?? "").Trim();
                    string autoId = (cur.AutomationId ?? "").Trim();
                    System.Windows.Rect rect = cur.BoundingRectangle;
                    bool hasRect = !rect.IsEmpty && rect.Width > 0 && rect.Height > 0 && !double.IsInfinity(rect.Width);

                    if (depth > 0 && !cur.IsOffscreen && hasRect && (InteractiveTypes.Contains(typeName) || !string.IsNullOrEmpty(name))) {
                        string val = "";
                        object vpObj;
                        if (el.TryGetCurrentPattern(ValuePattern.Pattern, out vpObj)) {
                            try {
                                string rawVal = ((ValuePattern)vpObj).Current.Value ?? "";
                                val = rawVal.Length > 80 ? rawVal.Substring(0, 77) + "..." : rawVal;
                            } catch {}
                        }
                        if (name.Length > 100) name = name.Substring(0, 97) + "...";

                        int x = (int)Math.Round(rect.X);
                        int y = (int)Math.Round(rect.Y);
                        int w = (int)Math.Round(rect.Width);
                        int h = (int)Math.Round(rect.Height);

                        var info = new Dictionary<string, object> {
                            { "index", results.Count },
                            { "type", typeName },
                            { "name", name },
                            { "automation_id", autoId },
                            { "enabled", cur.IsEnabled },
                            { "x", x },
                            { "y", y },
                            { "width", w },
                            { "height", h },
                            { "cx", x + w / 2 },
                            { "cy", y + h / 2 }
                        };
                        if (!string.IsNullOrEmpty(val)) info["value"] = val;

                        results.Add(new ElementRecord { Element = el, Info = info });
                    }

                    if (depth < maxDepth) {
                        AutomationElement child = walker.GetFirstChild(el);
                        int siblingGuard = 0;
                        while (child != null && siblingGuard < 200) {
                            queue.Enqueue(new KeyValuePair<AutomationElement, int>(child, depth + 1));
                            child = walker.GetNextSibling(child);
                            siblingGuard++;
                        }
                    }
                } catch {}
            }
            return results;
        }

        public static List<Dictionary<string, object>> GetTree(IntPtr hwnd, int maxDepth, int maxItems) {
            IntPtr targetHwnd = ResolveTargetHwnd(hwnd);
            RememberTreeConfig(targetHwnd, maxDepth, maxItems);
            var records = CollectElements(targetHwnd, maxDepth, maxItems);
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>(records.Count);
            foreach (var r in records) list.Add(r.Info);
            return list;
        }

        public static Dictionary<string, object> PerformAction(IntPtr hwnd, int? index, string name, string automationId, string controlType, string action, string text, int? maxDepth, int? maxItems, bool allowMouseFallback, OverlayManager overlay) {
            IntPtr targetHwnd = ResolveTargetHwnd(hwnd);
            int effectiveDepth;
            int effectiveItems;
            GetActionSearchLimits(targetHwnd, maxDepth, maxItems, out effectiveDepth, out effectiveItems);
            var records = CollectElements(targetHwnd, effectiveDepth, effectiveItems);
            ElementRecord match = null;

            foreach (var r in records) {
                if (index.HasValue && (int)r.Info["index"] == index.Value) {
                    match = r;
                    break;
                }
                if (!string.IsNullOrEmpty(automationId) && string.Equals((string)r.Info["automation_id"], automationId, StringComparison.OrdinalIgnoreCase)) {
                    if (string.IsNullOrEmpty(controlType) || string.Equals((string)r.Info["type"], controlType, StringComparison.OrdinalIgnoreCase)) {
                        match = r;
                        break;
                    }
                }
                if (!string.IsNullOrEmpty(name)) {
                    string elName = (string)r.Info["name"];
                    bool nameOk = string.Equals(elName, name, StringComparison.OrdinalIgnoreCase) ||
                                  elName.IndexOf(name, StringComparison.OrdinalIgnoreCase) >= 0;
                    if (nameOk && (string.IsNullOrEmpty(controlType) || string.Equals((string)r.Info["type"], controlType, StringComparison.OrdinalIgnoreCase))) {
                        match = r;
                        break;
                    }
                }
            }

            if (match == null) {
                throw new Exception(string.Format("UIA element not found matching query (max_depth={0}, max_items={1})", effectiveDepth, effectiveItems));
            }

            int cx = (int)match.Info["cx"];
            int cy = (int)match.Info["cy"];
            string act = (action ?? "click").ToLowerInvariant();
            string label = !string.IsNullOrEmpty((string)match.Info["name"]) ? (string)match.Info["name"] : (string)match.Info["type"];

            bool usedMouseFallback = false;
            if (act == "invoke") {
                object p;
                if (match.Element.TryGetCurrentPattern(InvokePattern.Pattern, out p)) {
                    if (overlay != null) overlay.TriggerClickRipple(cx, cy, "left", "UIA: " + label);
                    ((InvokePattern)p).Invoke();
                } else if (allowMouseFallback) {
                    usedMouseFallback = true;
                    InputEngine.MouseClick("left", 1, cx, cy, overlay);
                } else {
                    throw new Exception("Control does not support InvokePattern without physical mouse fallback (pass allow_mouse_fallback=true if cursor input is allowed)");
                }
            } else if (act == "toggle") {
                object p;
                if (match.Element.TryGetCurrentPattern(TogglePattern.Pattern, out p)) {
                    if (overlay != null) overlay.TriggerClickRipple(cx, cy, "left", "UIA: " + label);
                    ((TogglePattern)p).Toggle();
                } else if (allowMouseFallback) {
                    usedMouseFallback = true;
                    InputEngine.MouseClick("left", 1, cx, cy, overlay);
                } else {
                    throw new Exception("Control does not support TogglePattern without physical mouse fallback (pass allow_mouse_fallback=true if cursor input is allowed)");
                }
            } else if (act == "select") {
                object p;
                if (match.Element.TryGetCurrentPattern(SelectionItemPattern.Pattern, out p)) {
                    if (overlay != null) overlay.TriggerClickRipple(cx, cy, "left", "UIA: " + label);
                    ((SelectionItemPattern)p).Select();
                } else if (allowMouseFallback) {
                    usedMouseFallback = true;
                    InputEngine.MouseClick("left", 1, cx, cy, overlay);
                } else {
                    throw new Exception("Control does not support SelectionItemPattern without physical mouse fallback (pass allow_mouse_fallback=true if cursor input is allowed)");
                }
            } else if (act == "set_value" || act == "type") {
                object p;
                if (match.Element.TryGetCurrentPattern(ValuePattern.Pattern, out p) && !((ValuePattern)p).Current.IsReadOnly) {
                    if (overlay != null) overlay.TriggerClickRipple(cx, cy, "left", "UIA Set: " + label);
                    ((ValuePattern)p).SetValue(text ?? "");
                } else if (allowMouseFallback) {
                    usedMouseFallback = true;
                    InputEngine.MouseClick("left", 1, cx, cy, overlay);
                    Thread.Sleep(40);
                    InputEngine.SendKeyChord("Ctrl+A", 30, overlay);
                    Thread.Sleep(20);
                    InputEngine.TypeText(text ?? "");
                } else {
                    throw new Exception("Control does not support writable ValuePattern without physical mouse/keyboard fallback (pass allow_mouse_fallback=true if cursor input is allowed)");
                }
            } else if (act == "focus") {
                match.Element.SetFocus();
            } else if (act == "click") {
                object p;
                if (match.Element.TryGetCurrentPattern(InvokePattern.Pattern, out p)) {
                    if (overlay != null) overlay.TriggerClickRipple(cx, cy, "left", "UIA: " + label);
                    ((InvokePattern)p).Invoke();
                } else if (match.Element.TryGetCurrentPattern(TogglePattern.Pattern, out p)) {
                    if (overlay != null) overlay.TriggerClickRipple(cx, cy, "left", "UIA: " + label);
                    ((TogglePattern)p).Toggle();
                } else if (match.Element.TryGetCurrentPattern(SelectionItemPattern.Pattern, out p)) {
                    if (overlay != null) overlay.TriggerClickRipple(cx, cy, "left", "UIA: " + label);
                    ((SelectionItemPattern)p).Select();
                } else if (allowMouseFallback) {
                    usedMouseFallback = true;
                    if (overlay != null) overlay.ShowBanner("Clic en " + label);
                    InputEngine.MouseClick("left", 1, cx, cy, overlay);
                } else {
                    throw new Exception("Control does not support Invoke/Toggle/SelectionItem patterns without physical mouse fallback (pass allow_mouse_fallback=true if cursor input is allowed)");
                }
            } else {
                throw new Exception("Unknown UIA action: " + act);
            }

            return new Dictionary<string, object> {
                { "status", "ok" },
                { "action", act },
                { "used_mouse_fallback", usedMouseFallback },
                { "element", match.Info }
            };
        }
    }

    public static class Program {
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        private static DxgiDuplicator _dxgi;
        private static OverlayManager _overlay;
        private static IntPtr _defaultDesktop = IntPtr.Zero;

        // Remember last screenshot transform so image-space coords map back accurately
        private static readonly object _coordLock = new object();
        private static int _lastScreenX = 0;
        private static int _lastScreenY = 0;
        private static int _lastScreenW = 1920;
        private static int _lastScreenH = 1080;
        private static int _lastImgW = 1920;
        private static int _lastImgH = 1080;

        private static void AttachDefaultDesktop() {
            try {
                uint[] masks = new uint[] { 0x01FF, 0x00C3, 0x0041 };
                foreach (uint m in masks) {
                    _defaultDesktop = NativeMethods.OpenDesktop("Default", 0, false, m);
                    if (_defaultDesktop != IntPtr.Zero) break;
                }
                if (_defaultDesktop == IntPtr.Zero) {
                    _defaultDesktop = NativeMethods.OpenInputDesktop(0, false, 0x00C3);
                }
                if (_defaultDesktop != IntPtr.Zero) {
                    NativeMethods.SetThreadDesktop(_defaultDesktop);
                }
            } catch {}
        }

        [STAThread]
        public static int Main(string[] args) {
            AttachDefaultDesktop();
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            NativeMethods.EnableDpiAwareness();

            if (args.Length > 0 && args[0] == "--daemon") {
                return RunDaemon();
            }

            // One-shot CLI helper for quick smoke testing
            if (args.Length == 0) {
                WriteJsonLine(new Dictionary<string, object> { { "error", "Usage: DesktopDriver.exe --daemon | <cmd>" } });
                return 1;
            }

            _dxgi = new DxgiDuplicator();
            try {
                var req = new Dictionary<string, object> { { "cmd", args[0] } };
                if (args.Length > 1) req["path"] = args[1];
                var resp = DispatchCommand(req);
                WriteJsonLine(resp);
                return resp.ContainsKey("error") ? 1 : 0;
            } finally {
                _dxgi.Dispose();
            }
        }

        private static int RunDaemon() {
            _dxgi = new DxgiDuplicator();
            _overlay = new OverlayManager();
            _overlay.Start(_defaultDesktop);

            try {
                string line;
                while ((line = Console.ReadLine()) != null) {
                    line = line.Trim();
                    if (line.Length == 0) continue;

                    Dictionary<string, object> req;
                    string reqId = null;
                    try {
                        req = Json.Deserialize<Dictionary<string, object>>(line);
                        if (req != null && req.ContainsKey("id") && req["id"] != null) {
                            reqId = Convert.ToString(req["id"]);
                        }
                    } catch (Exception ex) {
                        WriteJsonLine(new Dictionary<string, object> { { "error", "Invalid JSON: " + ex.Message } });
                        continue;
                    }

                    Dictionary<string, object> resp;
                    try {
                        resp = DispatchCommand(req);
                    } catch (Exception ex) {
                        resp = new Dictionary<string, object> { { "error", ex.Message } };
                    }
                    if (reqId != null) resp["id"] = reqId;
                    WriteJsonLine(resp);

                    if (GetString(req, "cmd") == "shutdown") break;
                }
            } finally {
                InputEngine.ReleaseAllHeld();
                if (_overlay != null) _overlay.Dispose();
                if (_dxgi != null) _dxgi.Dispose();
            }
            return 0;
        }

        private static void WriteJsonLine(Dictionary<string, object> obj) {
            Console.Out.WriteLine(Json.Serialize(obj));
            Console.Out.Flush();
        }

        private static Dictionary<string, object> DispatchCommand(Dictionary<string, object> req) {
            string cmd = (GetString(req, "cmd") ?? "").ToLowerInvariant();
            switch (cmd) {
                case "ping":
                    return new Dictionary<string, object> {
                        { "status", "ok" },
                        { "pid", Process.GetCurrentProcess().Id },
                        { "overlay_enabled", _overlay != null && _overlay.Enabled },
                        { "aborted", _overlay != null && _overlay.AbortRequested }
                    };
                case "shutdown":
                    return new Dictionary<string, object> { { "status", "ok" } };
                case "list_windows":
                    return HandleListWindows();
                case "focus_window":
                    return HandleFocusWindow(req);
                case "screenshot":
                    return HandleScreenshot(req);
                case "act":
                    return HandleActBatch(req);
                case "ui_tree":
                    return HandleUiTree(req);
                case "ui_action":
                    return HandleUiAction(req);
                case "overlay":
                    return HandleOverlay(req);
                default:
                    return new Dictionary<string, object> { { "error", "Unknown command: " + cmd } };
            }
        }

        private static Dictionary<string, object> HandleListWindows() {
            IntPtr fg = NativeMethods.GetForegroundWindow();
            int selfPid = Process.GetCurrentProcess().Id;
            List<Dictionary<string, object>> windows = new List<Dictionary<string, object>>();

            NativeMethods.EnumDesktopWindows(_defaultDesktop, (hWnd, lParam) => {
                if (!NativeMethods.IsWindowVisible(hWnd)) return true;
                if (NativeMethods.IsWindowCloaked(hWnd)) return true;

                uint pid;
                NativeMethods.GetWindowThreadProcessId(hWnd, out pid);
                if ((int)pid == selfPid) return true;

                StringBuilder sb = new StringBuilder(512);
                NativeMethods.GetWindowText(hWnd, sb, 512);
                string title = sb.ToString().Trim();
                if (string.IsNullOrEmpty(title)) return true;

                bool minimized = NativeMethods.IsIconic(hWnd);
                Rectangle bounds = NativeMethods.GetExtendedWindowBounds(hWnd);
                if (!minimized && (bounds.Width <= 10 || bounds.Height <= 10)) return true;

                string procName = "";
                try { procName = Process.GetProcessById((int)pid).ProcessName; } catch {}

                windows.Add(new Dictionary<string, object> {
                    { "hwnd", (long)hWnd },
                    { "title", title },
                    { "process", procName },
                    { "pid", pid },
                    { "x", bounds.X },
                    { "y", bounds.Y },
                    { "width", bounds.Width },
                    { "height", bounds.Height },
                    { "minimized", minimized },
                    { "is_foreground", hWnd == fg }
                });
                return true;
            }, IntPtr.Zero);

            return new Dictionary<string, object> {
                { "status", "ok" },
                { "foreground_hwnd", (long)fg },
                { "windows", windows }
            };
        }

        private static Dictionary<string, object> HandleFocusWindow(Dictionary<string, object> req) {
            long hwndVal = GetLong(req, "hwnd", 0);
            if (hwndVal == 0) return new Dictionary<string, object> { { "error", "Missing hwnd" } };
            IntPtr hWnd = new IntPtr(hwndVal);
            if (!NativeMethods.IsWindow(hWnd)) return new Dictionary<string, object> { { "error", "Invalid hwnd" } };
            InputEngine.FocusWindow(hWnd);
            if (_overlay != null) _overlay.ShowBanner("Ventana enfocada");
            return new Dictionary<string, object> { { "status", "ok" }, { "hwnd", hwndVal } };
        }

        private static Dictionary<string, object> HandleScreenshot(Dictionary<string, object> req) {
            long hwndVal = GetLong(req, "hwnd", 0);
            int monitorIndex = GetInt(req, "monitor", 0);
            int maxWidth = GetInt(req, "max_width", 1280);
            int quality = GetInt(req, "quality", 82);
            string mode = (GetString(req, "mode") ?? "auto").ToLowerInvariant();
            string outPath = GetString(req, "path");
            bool returnBase64 = GetBool(req, "inline", true);

            Bitmap rawBmp = null;
            string engineUsed = "";
            string dxgiErr = null;
            int srcX = 0, srcY = 0, srcW = 0, srcH = 0;

            try {
                if (hwndVal != 0) {
                    IntPtr hWnd = new IntPtr(hwndVal);
                    if (!NativeMethods.IsWindow(hWnd)) {
                        return new Dictionary<string, object> { { "error", "Invalid window HWND" } };
                    }
                    if (NativeMethods.IsIconic(hWnd)) {
                        if (GetBool(req, "restore", false)) {
                            InputEngine.FocusWindow(hWnd);
                        } else {
                            return new Dictionary<string, object> {
                                { "error", "Window is minimized. Call operator_desktop_focus_window first or pass restore=true." }
                            };
                        }
                    }
                    Rectangle b = NativeMethods.GetExtendedWindowBounds(hWnd);
                    if (b.Width <= 0 || b.Height <= 0) {
                        return new Dictionary<string, object> { { "error", "Window has empty bounds" } };
                    }
                    srcX = b.X; srcY = b.Y; srcW = b.Width; srcH = b.Height;

                    if (mode == "auto" || mode == "window") {
                        rawBmp = CaptureWindowPrintWindow(hWnd, srcW, srcH);
                        if (rawBmp != null && !IsBitmapUniformBlack(rawBmp)) {
                            engineUsed = "printwindow";
                        } else {
                            if (rawBmp != null) { rawBmp.Dispose(); rawBmp = null; }
                        }
                    }

                    if (rawBmp == null) {
                        rawBmp = CaptureRegionBitBlt(srcX, srcY, srcW, srcH);
                        engineUsed = "gdi_bitblt";
                    }
                } else {
                    Screen[] screens = Screen.AllScreens;
                    Screen targetScreen = (monitorIndex >= 0 && monitorIndex < screens.Length)
                        ? screens[monitorIndex]
                        : Screen.PrimaryScreen;
                    Rectangle b = targetScreen.Bounds;
                    srcX = b.X; srcY = b.Y; srcW = b.Width; srcH = b.Height;

                    if ((mode == "auto" || mode == "dxgi") && _dxgi != null) {
                        rawBmp = _dxgi.CaptureOutput(Math.Max(0, monitorIndex), 150, out dxgiErr);
                        if (rawBmp != null) {
                            engineUsed = "dxgi";
                            srcW = rawBmp.Width;
                            srcH = rawBmp.Height;
                        }
                    }

                    if (rawBmp == null) {
                        rawBmp = CaptureRegionBitBlt(srcX, srcY, srcW, srcH);
                        engineUsed = "gdi_bitblt";
                    }
                }

                int outW = srcW;
                int outH = srcH;
                Bitmap finalBmp = rawBmp;
                if (maxWidth > 0 && srcW > maxWidth) {
                    outW = maxWidth;
                    outH = Math.Max(1, (int)Math.Round((double)srcH * maxWidth / srcW));
                    finalBmp = new Bitmap(outW, outH, PixelFormat.Format24bppRgb);
                    using (Graphics g = Graphics.FromImage(finalBmp)) {
                        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        g.SmoothingMode = SmoothingMode.HighQuality;
                        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                        g.DrawImage(rawBmp, 0, 0, outW, outH);
                    }
                }

                lock (_coordLock) {
                    _lastScreenX = srcX;
                    _lastScreenY = srcY;
                    _lastScreenW = srcW;
                    _lastScreenH = srcH;
                    _lastImgW = outW;
                    _lastImgH = outH;
                }

                if (!string.IsNullOrEmpty(outPath)) {
                    string dir = Path.GetDirectoryName(outPath);
                    if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);
                    string ext = Path.GetExtension(outPath).ToLowerInvariant();
                    if (ext == ".png") finalBmp.Save(outPath, ImageFormat.Png);
                    else SaveJpeg(finalBmp, outPath, quality);
                }

                string b64 = "";
                if (returnBase64) {
                    using (MemoryStream ms = new MemoryStream()) {
                        SaveJpeg(finalBmp, ms, quality);
                        b64 = Convert.ToBase64String(ms.ToArray());
                    }
                }

                if (!object.ReferenceEquals(finalBmp, rawBmp)) finalBmp.Dispose();

                var resp = new Dictionary<string, object> {
                    { "status", "ok" },
                    { "engine", engineUsed },
                    { "screen_x", srcX },
                    { "screen_y", srcY },
                    { "screen_width", srcW },
                    { "screen_height", srcH },
                    { "image_width", outW },
                    { "image_height", outH },
                    { "mime_type", "image/jpeg" }
                };
                if (!string.IsNullOrEmpty(outPath)) resp["path"] = outPath;
                if (!string.IsNullOrEmpty(dxgiErr)) resp["dxgi_note"] = dxgiErr;
                if (returnBase64) resp["image_base64"] = b64;
                return resp;
            } finally {
                if (rawBmp != null) rawBmp.Dispose();
            }
        }

        private static Bitmap CaptureWindowPrintWindow(IntPtr hWnd, int w, int h) {
            Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb);
            using (Graphics g = Graphics.FromImage(bmp)) {
                IntPtr hdc = g.GetHdc();
                try {
                    bool ok = NativeMethods.PrintWindow(hWnd, hdc, NativeMethods.PW_RENDERFULLCONTENT);
                    if (!ok) {
                        bmp.Dispose();
                        return null;
                    }
                } finally {
                    g.ReleaseHdc(hdc);
                }
            }
            return bmp;
        }

        private static Bitmap CaptureRegionBitBlt(int x, int y, int w, int h) {
            Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb);
            IntPtr hdcSrc = NativeMethods.GetDC(IntPtr.Zero);
            try {
                using (Graphics g = Graphics.FromImage(bmp)) {
                    IntPtr hdcDest = g.GetHdc();
                    try {
                        NativeMethods.BitBlt(hdcDest, 0, 0, w, h, hdcSrc, x, y, NativeMethods.SRCCOPY);
                    } finally {
                        g.ReleaseHdc(hdcDest);
                    }
                }
            } finally {
                NativeMethods.ReleaseDC(IntPtr.Zero, hdcSrc);
            }
            return bmp;
        }

        private static bool IsBitmapUniformBlack(Bitmap bmp) {
            int stepX = Math.Max(1, bmp.Width / 8);
            int stepY = Math.Max(1, bmp.Height / 8);
            for (int y = stepY / 2; y < bmp.Height; y += stepY) {
                for (int x = stepX / 2; x < bmp.Width; x += stepX) {
                    Color c = bmp.GetPixel(x, y);
                    if (c.R != 0 || c.G != 0 || c.B != 0) return false;
                }
            }
            return true;
        }

        private static ImageCodecInfo GetJpegCodec() {
            foreach (ImageCodecInfo codec in ImageCodecInfo.GetImageEncoders()) {
                if (codec.FormatID == ImageFormat.Jpeg.Guid) return codec;
            }
            return null;
        }

        private static void SaveJpeg(Bitmap bmp, string path, int quality) {
            using (FileStream fs = new FileStream(path, FileMode.Create, FileAccess.Write)) {
                SaveJpeg(bmp, fs, quality);
            }
        }

        private static void SaveJpeg(Bitmap bmp, Stream stream, int quality) {
            ImageCodecInfo codec = GetJpegCodec();
            if (codec == null) {
                bmp.Save(stream, ImageFormat.Jpeg);
                return;
            }
            using (EncoderParameters ep = new EncoderParameters(1)) {
                ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, (long)Math.Max(30, Math.Min(98, quality)));
                bmp.Save(stream, codec, ep);
            }
        }

        private static Point MapCoord(int x, int y, string coordSpace) {
            if (string.Equals(coordSpace, "screen", StringComparison.OrdinalIgnoreCase)) {
                return new Point(x, y);
            }
            lock (_coordLock) {
                if (_lastImgW <= 0 || _lastImgH <= 0) return new Point(x, y);
                int sx = _lastScreenX + (int)Math.Round((double)x * _lastScreenW / _lastImgW);
                int sy = _lastScreenY + (int)Math.Round((double)y * _lastScreenH / _lastImgH);
                return new Point(sx, sy);
            }
        }

        private static Dictionary<string, object> HandleActBatch(Dictionary<string, object> req) {
            if (_overlay != null && _overlay.AbortRequested) {
                return new Dictionary<string, object> {
                    { "status", "aborted" },
                    { "error", "Aborted by user kill-switch. Call operator_desktop_overlay(clear_abort: true) before resuming." }
                };
            }

            string coordSpace = (GetString(req, "coord_space") ?? "image").ToLowerInvariant();
            string statusLabel = GetString(req, "label") ?? "Antigravity operando";
            int settleMs = GetInt(req, "settle_ms", 120);
            bool captureAfter = GetBool(req, "capture_after", true);
            long capHwnd = GetLong(req, "hwnd", 0);

            if (_overlay != null) _overlay.ShowBanner(statusLabel);

            ArrayList actions = req.ContainsKey("actions") ? req["actions"] as ArrayList : null;
            int executed = 0;

            if (actions != null) {
                foreach (object item in actions) {
                    if (_overlay != null && _overlay.AbortRequested) {
                        InputEngine.ReleaseAllHeld();
                        return new Dictionary<string, object> {
                            { "status", "aborted" },
                            { "executed", executed },
                            { "error", "Aborted mid-batch by user hotkey" }
                        };
                    }

                    Dictionary<string, object> act = item as Dictionary<string, object>;
                    if (act == null) continue;
                    string type = (GetString(act, "type") ?? "").ToLowerInvariant();
                    string actSpace = (GetString(act, "coord_space") ?? coordSpace).ToLowerInvariant();

                    switch (type) {
                        case "focus": {
                            long hw = GetLong(act, "hwnd", capHwnd);
                            if (hw != 0) InputEngine.FocusWindow(new IntPtr(hw));
                            break;
                        }
                        case "move": {
                            Point pt = MapCoord(GetInt(act, "x", 0), GetInt(act, "y", 0), actSpace);
                            InputEngine.MouseMoveSmooth(pt.X, pt.Y, _overlay);
                            break;
                        }
                        case "move_rel": {
                            InputEngine.MouseMoveRelative(GetInt(act, "dx", 0), GetInt(act, "dy", 0), GetInt(act, "steps", 4));
                            break;
                        }
                        case "click":
                        case "double_click":
                        case "right_click": {
                            string btn = GetString(act, "button") ?? (type == "right_click" ? "right" : "left");
                            int count = GetInt(act, "count", type == "double_click" ? 2 : 1);
                            int? mx = null, my = null;
                            if (act.ContainsKey("x") && act.ContainsKey("y")) {
                                Point pt = MapCoord(GetInt(act, "x", 0), GetInt(act, "y", 0), actSpace);
                                mx = pt.X;
                                my = pt.Y;
                            }
                            InputEngine.MouseClick(btn, count, mx, my, _overlay);
                            break;
                        }
                        case "drag": {
                            Point p1 = MapCoord(GetInt(act, "from_x", 0), GetInt(act, "from_y", 0), actSpace);
                            Point p2 = MapCoord(GetInt(act, "to_x", 0), GetInt(act, "to_y", 0), actSpace);
                            InputEngine.MouseDrag(p1.X, p1.Y, p2.X, p2.Y, _overlay);
                            break;
                        }
                        case "scroll": {
                            int? mx = null, my = null;
                            if (act.ContainsKey("x") && act.ContainsKey("y")) {
                                Point pt = MapCoord(GetInt(act, "x", 0), GetInt(act, "y", 0), actSpace);
                                mx = pt.X;
                                my = pt.Y;
                            }
                            InputEngine.MouseScroll(GetInt(act, "delta", 0), GetInt(act, "dx", 0), mx, my, _overlay);
                            break;
                        }
                        case "key": {
                            string key = GetString(act, "key");
                            int hold = GetInt(act, "hold_ms", 50);
                            if (!string.IsNullOrEmpty(key)) InputEngine.SendKeyChord(key, hold, _overlay);
                            break;
                        }
                        case "type": {
                            string txt = GetString(act, "text");
                            int delay = GetInt(act, "delay_ms", 0);
                            if (!string.IsNullOrEmpty(txt)) InputEngine.TypeText(txt, delay);
                            break;
                        }
                        case "wait": {
                            int ms = Math.Max(0, Math.Min(10000, GetInt(act, "ms", 200)));
                            int elapsed = 0;
                            while (elapsed < ms) {
                                if (_overlay != null && _overlay.AbortRequested) break;
                                int s = Math.Min(25, ms - elapsed);
                                Thread.Sleep(s);
                                elapsed += s;
                            }
                            break;
                        }
                        default:
                            return new Dictionary<string, object> { { "error", "Unknown action type: " + type }, { "executed", executed } };
                    }
                    executed++;
                }
            }

            if (settleMs > 0) Thread.Sleep(Math.Min(3000, settleMs));

            var resp = new Dictionary<string, object> {
                { "status", "ok" },
                { "executed", executed }
            };

            if (captureAfter) {
                var capReq = new Dictionary<string, object> {
                    { "hwnd", capHwnd },
                    { "monitor", GetInt(req, "monitor", 0) },
                    { "max_width", GetInt(req, "max_width", 1280) },
                    { "quality", GetInt(req, "quality", 82) },
                    { "mode", GetString(req, "mode") ?? "auto" },
                    { "inline", true }
                };
                var cap = HandleScreenshot(capReq);
                foreach (var kv in cap) {
                    if (kv.Key != "status") resp[kv.Key] = kv.Value;
                }
            }

            return resp;
        }

        private static Dictionary<string, object> HandleUiTree(Dictionary<string, object> req) {
            IntPtr hWnd = new IntPtr(GetLong(req, "hwnd", 0));
            int maxDepth = GetInt(req, "max_depth", 4);
            int maxItems = GetInt(req, "max_items", 120);
            var elements = UiAutomationEngine.GetTree(hWnd, maxDepth, maxItems);
            return new Dictionary<string, object> {
                { "status", "ok" },
                { "count", elements.Count },
                { "elements", elements }
            };
        }

        private static Dictionary<string, object> HandleUiAction(Dictionary<string, object> req) {
            if (_overlay != null && _overlay.AbortRequested) {
                return new Dictionary<string, object> { { "status", "aborted" }, { "error", "Aborted by user kill-switch" } };
            }
            IntPtr hWnd = new IntPtr(GetLong(req, "hwnd", 0));
            int? idx = GetNullableInt(req, "index");
            string name = GetString(req, "name");
            string autoId = GetString(req, "automation_id");
            string ctrlType = GetString(req, "control_type");
            string action = GetString(req, "action") ?? "click";
            string text = GetString(req, "text");
            int? maxDepth = GetNullableInt(req, "max_depth");
            int? maxItems = GetNullableInt(req, "max_items");
            bool allowMouseFallback = GetBool(req, "allow_mouse_fallback", false);
            bool captureAfter = GetBool(req, "capture_after", true);

            var res = UiAutomationEngine.PerformAction(hWnd, idx, name, autoId, ctrlType, action, text, maxDepth, maxItems, allowMouseFallback, _overlay);
            if (captureAfter) {
                Thread.Sleep(GetInt(req, "settle_ms", 120));
                var cap = HandleScreenshot(new Dictionary<string, object> {
                    { "hwnd", (long)hWnd },
                    { "max_width", GetInt(req, "max_width", 1280) },
                    { "quality", GetInt(req, "quality", 82) },
                    { "inline", true }
                });
                foreach (var kv in cap) {
                    if (kv.Key != "status") res[kv.Key] = kv.Value;
                }
            }
            return res;
        }

        private static Dictionary<string, object> HandleOverlay(Dictionary<string, object> req) {
            if (_overlay == null) return new Dictionary<string, object> { { "error", "Overlay only available in daemon mode" } };
            if (req.ContainsKey("enabled") && req["enabled"] != null) {
                _overlay.Enabled = GetBool(req, "enabled", true);
            }
            if (GetBool(req, "clear_abort", false)) {
                _overlay.ClearAbort();
            }
            string msg = GetString(req, "message");
            if (!string.IsNullOrEmpty(msg)) {
                _overlay.ShowBanner(msg, GetInt(req, "duration_ms", 3000));
            }
            return new Dictionary<string, object> {
                { "status", "ok" },
                { "enabled", _overlay.Enabled },
                { "aborted", _overlay.AbortRequested }
            };
        }

        private static string GetString(Dictionary<string, object> d, string k) {
            if (d == null || !d.ContainsKey(k) || d[k] == null) return null;
            return Convert.ToString(d[k]);
        }

        private static int GetInt(Dictionary<string, object> d, string k, int defVal) {
            if (d == null || !d.ContainsKey(k) || d[k] == null) return defVal;
            try { return Convert.ToInt32(d[k]); } catch { return defVal; }
        }

        private static int? GetNullableInt(Dictionary<string, object> d, string k) {
            if (d == null || !d.ContainsKey(k) || d[k] == null) return null;
            try { return (int?)Convert.ToInt32(d[k]); } catch { return null; }
        }

        private static long GetLong(Dictionary<string, object> d, string k, long defVal) {
            if (d == null || !d.ContainsKey(k) || d[k] == null) return defVal;
            try { return Convert.ToInt64(d[k]); } catch { return defVal; }
        }

        private static bool GetBool(Dictionary<string, object> d, string k, bool defVal) {
            if (d == null || !d.ContainsKey(k) || d[k] == null) return defVal;
            try { return Convert.ToBoolean(d[k]); } catch { return defVal; }
        }
    }
}
