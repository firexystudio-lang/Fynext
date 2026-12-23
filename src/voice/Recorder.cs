// Microphone helper for Fynext. Written for the C# 5 compiler that ships with Windows.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

namespace Fynext
{
    public static class Recorder
    {
        const int Count = 8;
        const int Bytes = 3200; // A tenth of a second.

        public static void Run()
        {
            // Fynext closes this pipe to stop the recording, also when it crashes.
            var watcher = new Thread(delegate()
            {
                try { using (Stream input = Console.OpenStandardInput()) while (input.ReadByte() >= 0) { } }
                catch (IOException) { }
                Environment.Exit(0);
            });
            watcher.IsBackground = true;
            watcher.Start();

            var format = new WAVEFORMATEX { Tag = 1, Channels = 1, Rate = 16000, BytesPerSecond = 32000, BlockAlign = 2, Bits = 16, Extra = 0 };
            var ready = new AutoResetEvent(false);
            IntPtr device;
            Check(waveInOpen(out device, 0xFFFFFFFF, ref format, ready.SafeWaitHandle.DangerousGetHandle(), IntPtr.Zero, 0x50000));
            int size = Marshal.SizeOf(typeof(WAVEHDR));
            var headers = new IntPtr[Count];
            for (int i = 0; i < Count; i++)
            {
                headers[i] = Marshal.AllocHGlobal(size);
                Marshal.StructureToPtr(new WAVEHDR { Data = Marshal.AllocHGlobal(Bytes), Length = Bytes }, headers[i], false);
                Check(waveInPrepareHeader(device, headers[i], size));
                Check(waveInAddBuffer(device, headers[i], size));
            }
            Check(waveInStart(device));
            var block = new byte[Bytes];
            using (Stream output = Console.OpenStandardOutput())
            {
                int next = 0;
                while (true)
                {
                    ready.WaitOne(1000);
                    while (true)
                    {
                        var header = (WAVEHDR)Marshal.PtrToStructure(headers[next], typeof(WAVEHDR));
                        if ((header.Flags & 1) == 0) break;
                        int recorded = (int)Math.Min((uint)Bytes, header.Recorded);
                        Marshal.Copy(header.Data, block, 0, recorded);
                        Check(waveInAddBuffer(device, headers[next], size));
                        next = (next + 1) % Count;
                        try { output.Write(block, 0, recorded); output.Flush(); }
                        catch (IOException) { return; }
                    }
                }
            }
        }

        static void Check(uint code)
        {
            if (code == 0) return;
            string reason = code == 2 || code == 6 ? "no microphone was found" : code == 4 ? "another program is using the microphone" : "sound error " + code;
            Console.Error.WriteLine("MIC: " + reason);
            Environment.Exit(3);
        }

        [StructLayout(LayoutKind.Sequential, Pack = 2)]
        struct WAVEFORMATEX { public ushort Tag; public ushort Channels; public uint Rate; public uint BytesPerSecond; public ushort BlockAlign; public ushort Bits; public ushort Extra; }
        [StructLayout(LayoutKind.Sequential)]
        struct WAVEHDR { public IntPtr Data; public uint Length; public uint Recorded; public IntPtr User; public uint Flags; public uint Loops; public IntPtr Next; public IntPtr Reserved; }

        [DllImport("winmm.dll")] static extern uint waveInOpen(out IntPtr device, uint id, ref WAVEFORMATEX format, IntPtr callback, IntPtr instance, uint flags);
        [DllImport("winmm.dll")] static extern uint waveInPrepareHeader(IntPtr device, IntPtr header, int size);
        [DllImport("winmm.dll")] static extern uint waveInAddBuffer(IntPtr device, IntPtr header, int size);
        [DllImport("winmm.dll")] static extern uint waveInStart(IntPtr device);
    }
}
