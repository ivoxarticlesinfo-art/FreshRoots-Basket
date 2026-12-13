$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$nativeInputSource = @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class AiyaDesktopInput
{
    [StructLayout(LayoutKind.Sequential)]
    private struct Input
    {
        public uint Type;
        public InputUnion Data;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion
    {
        [FieldOffset(0)] public MouseInput Mouse;
        [FieldOffset(0)] public KeyboardInput Keyboard;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MouseInput
    {
        public int X;
        public int Y;
        public uint Data;
        public uint Flags;
        public uint Time;
        public UIntPtr ExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KeyboardInput
    {
        public ushort VirtualKey;
        public ushort ScanCode;
        public uint Flags;
        public uint Time;
        public UIntPtr ExtraInfo;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint count, Input[] inputs, int inputSize);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetCursorPos(int x, int y);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr window, out NativeRect rectangle);

    [StructLayout(LayoutKind.Sequential)]
    private struct NativeRect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    public static int[] GetWindowBounds(long handle)
    {
        NativeRect rectangle;
        if (!GetWindowRect(new IntPtr(handle), out rectangle))
            throw new InvalidOperationException("Could not read the target window bounds.");
        return new[] { rectangle.Left, rectangle.Top, rectangle.Right, rectangle.Bottom };
    }

    public static uint GetForegroundProcessId()
    {
        uint processId;
        GetWindowThreadProcessId(GetForegroundWindow(), out processId);
        return processId;
    }

    public static void Click(int x, int y)
    {
        if (!SetCursorPos(x, y))
            throw new InvalidOperationException("Could not move the pointer to the target window.");
        Send(new[]
        {
            Mouse(0x0002, 0),
            Mouse(0x0004, 0)
        });
    }

    public static void TypeText(string text)
    {
        var inputs = new List<Input>(text.Length * 2);
        foreach (char character in text)
        {
            inputs.Add(Unicode(character, 0));
            inputs.Add(Unicode(character, 0x0002));
        }
        if (inputs.Count > 0) Send(inputs.ToArray());
    }

    public static void PressKey(ushort virtualKey)
    {
        Send(new[]
        {
            Key(virtualKey, 0),
            Key(virtualKey, 0x0002)
        });
    }

    public static void Scroll(int x, int y, int delta)
    {
        if (!SetCursorPos(x, y))
            throw new InvalidOperationException("Could not move the pointer to the target window.");
        Send(new[] { Mouse(0x0800, unchecked((uint)delta)) });
    }

    private static Input Mouse(uint flags, uint data)
    {
        return new Input
        {
            Type = 0,
            Data = new InputUnion
            {
                Mouse = new MouseInput { Data = data, Flags = flags }
            }
        };
    }

    private static Input Unicode(char character, uint flags)
    {
        return new Input
        {
            Type = 1,
            Data = new InputUnion
            {
                Keyboard = new KeyboardInput
                {
                    ScanCode = character,
                    Flags = 0x0004 | flags
                }
            }
        };
    }

    private static Input Key(ushort virtualKey, uint flags)
    {
        return new Input
        {
            Type = 1,
            Data = new InputUnion
            {
                Keyboard = new KeyboardInput { VirtualKey = virtualKey, Flags = flags }
            }
        };
    }

    private static void Send(Input[] inputs)
    {
        if (SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Input))) != inputs.Length)
            throw new InvalidOperationException("Windows did not accept the requested input.");
    }
}
"@
Add-Type -TypeDefinition $nativeInputSource -Language CSharp | Out-Null

$script:elementSnapshots = @{}
$keyCodes = @{
    Enter = 0x0D
    Escape = 0x1B
    Tab = 0x09
    Space = 0x20
    Backspace = 0x08
    Delete = 0x2E
    Up = 0x26
    Down = 0x28
    Left = 0x25
    Right = 0x27
    Home = 0x24
    End = 0x23
}

function Get-AccessibleControls([long]$windowHandle, [int]$limit) {
    $root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]$windowHandle)
    if ($null -eq $root) { throw 'The target application window is no longer available.' }

    $elements = $root.FindAll(
        [System.Windows.Automation.TreeScope]::Descendants,
        [System.Windows.Automation.Condition]::TrueCondition
    )
    $snapshot = [System.Collections.Generic.List[object]]::new()
    $controls = [System.Collections.Generic.List[object]]::new()
    foreach ($element in $elements) {
        try {
            $current = $element.Current
            if ($current.IsOffscreen -or $current.IsPassword -or [string]::IsNullOrWhiteSpace($current.Name)) { continue }
            $bounds = $current.BoundingRectangle
            if ($bounds.IsEmpty -or $bounds.Width -lt 1 -or $bounds.Height -lt 1) { continue }
            $id = $snapshot.Count
            $snapshot.Add($element)
            $controls.Add(@{
                id = $id
                name = $current.Name.Substring(0, [Math]::Min(200, $current.Name.Length))
                type = $current.ControlType.ProgrammaticName
                automationId = $current.AutomationId
                enabled = $current.IsEnabled
                bounds = @{
                    x = [Math]::Round($bounds.Left)
                    y = [Math]::Round($bounds.Top)
                    width = [Math]::Round($bounds.Width)
                    height = [Math]::Round($bounds.Height)
                }
            })
            if ($controls.Count -ge $limit) { break }
        } catch {
            continue
        }
    }
    $script:elementSnapshots[[string]$windowHandle] = $snapshot
    return ,$controls.ToArray()
}

function Assert-TargetForegroundProcess([long]$processId) {
    if ([AiyaDesktopInput]::GetForegroundProcessId() -ne [uint32]$processId) {
        throw 'The selected application is not in the foreground; refusing to send input.'
    }
}

function Invoke-Request($request) {
    $windowHandle = [long]$request.windowHandle
    switch ($request.action) {
        'inspect' {
            return Get-AccessibleControls $windowHandle ([Math]::Min(250, [Math]::Max(1, [int]$request.limit)))
        }
        'click' {
            Assert-TargetForegroundProcess ([long]$request.processId)
            $snapshot = $script:elementSnapshots[[string]$windowHandle]
            $index = [int]$request.controlId
            if ($null -eq $snapshot -or $index -lt 0 -or $index -ge $snapshot.Count) {
                throw 'That control is no longer in the latest UI snapshot; inspect the app again.'
            }
            $element = $snapshot[$index]
            $current = $element.Current
            if (-not $current.IsEnabled -or $current.IsOffscreen) {
                throw 'That control is no longer available.'
            }
            $bounds = $current.BoundingRectangle
            $x = [int][Math]::Round($bounds.Left + ($bounds.Width / 2))
            $y = [int][Math]::Round($bounds.Top + ($bounds.Height / 2))
            $windowBounds = [AiyaDesktopInput]::GetWindowBounds($windowHandle)
            if ($x -lt $windowBounds[0] -or $x -gt $windowBounds[2] -or $y -lt $windowBounds[1] -or $y -gt $windowBounds[3]) {
                throw 'The control is outside the approved application window.'
            }
            [AiyaDesktopInput]::Click($x, $y)
            return @{ clicked = $current.Name }
        }
        'clickAt' {
            Assert-TargetForegroundProcess ([long]$request.processId)
            $windowBounds = [AiyaDesktopInput]::GetWindowBounds($windowHandle)
            $x = [int]$request.x
            $y = [int]$request.y
            if ($x -lt $windowBounds[0] -or $x -gt $windowBounds[2] -or $y -lt $windowBounds[1] -or $y -gt $windowBounds[3]) {
                throw 'The requested point is outside the approved application window.'
            }
            [AiyaDesktopInput]::Click($x, $y)
            return @{ clickedAt = @{ x = $x; y = $y } }
        }
        'typeText' {
            Assert-TargetForegroundProcess ([long]$request.processId)
            $text = [string]$request.text
            if ($text.Length -gt 1000) { throw 'Text input is limited to 1,000 characters per action.' }
            $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
            if ($null -eq $focused -or $focused.Current.IsPassword) { throw 'Typing into a password field is blocked.' }
            [AiyaDesktopInput]::TypeText($text)
            return @{ typedCharacters = $text.Length }
        }
        'pressKey' {
            Assert-TargetForegroundProcess ([long]$request.processId)
            $key = [string]$request.key
            if (-not $keyCodes.ContainsKey($key)) { throw 'That key is not available to the app-control tools.' }
            $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
            if ($null -ne $focused -and $focused.Current.IsPassword) { throw 'Keyboard input in a password field is blocked.' }
            [AiyaDesktopInput]::PressKey([ushort]$keyCodes[$key])
            return @{ pressed = $key }
        }
        'scroll' {
            Assert-TargetForegroundProcess ([long]$request.processId)
            $windowBounds = [AiyaDesktopInput]::GetWindowBounds($windowHandle)
            $x = [int][Math]::Round(($windowBounds[0] + $windowBounds[2]) / 2)
            $y = [int][Math]::Round(($windowBounds[1] + $windowBounds[3]) / 2)
            $direction = [string]$request.direction
            if ($direction -ne 'up' -and $direction -ne 'down') { throw 'Scroll direction must be up or down.' }
            $steps = [Math]::Min(5, [Math]::Max(1, [int]$request.steps))
            $delta = if ($direction -eq 'up') { 120 * $steps } else { -120 * $steps }
            [AiyaDesktopInput]::Scroll($x, $y, $delta)
            return @{ scrolled = $direction; steps = $steps }
        }
        default { throw 'Unsupported app-control operation.' }
    }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
    $requestId = $null
    try {
        $request = ConvertFrom-Json -InputObject $line
        $requestId = $request.id
        $result = Invoke-Request $request
        $response = @{ id = $requestId; ok = $true; result = $result }
    } catch {
        $response = @{ id = $requestId; ok = $false; error = $_.Exception.Message }
    }
    [Console]::Out.WriteLine(($response | ConvertTo-Json -Compress -Depth 6))
    [Console]::Out.Flush()
}
