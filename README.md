# Elsewhere

A first-person game about places that can't exist.

![The title screen: a white door standing alone in a desert at dusk, with a night world behind it](images/title.jpg)

A door in the desert opens onto another world. A hut is far bigger on the inside than on the outside. A corridor has no end. Follow the light through five chapters to find out who left it there.

## Play

### In your browser

**[Play Elsewhere online](https://coolman18181818.github.io/elsewhere/)**, with nothing to download. It works best on a computer with a mouse and keyboard, in Chrome or Edge. Other up-to-date browsers should work too, but they haven't been tested.

### As a Windows program

**[Download Elsewhere.exe](https://github.com/Coolman18181818/elsewhere/releases/latest/download/Elsewhere.exe)** and double-click it. It is one small file (about 1 MB) and there is nothing to install.

The first time, Windows may show a blue box that says "Windows protected your PC". It does that for any new program without a paid signing certificate. Click **More info**, then **Run anyway**. Your browser may also ask whether to keep the file. Choose **Keep**.

### Offline on Mac or Linux

Click the green **Code** button above, then **Download ZIP**. Unzip it and open `index.html` in your browser.

## Controls

| Key | What it does |
| --- | --- |
| Mouse | look around |
| W A S D | walk |
| Arrow keys | walk and turn |
| Shift | hurry |
| Space | jump |
| Esc or P | pause, pick a chapter, get your mouse pointer back |
| F11 | fullscreen |
| M | sound on or off |

On a touchscreen, drag on the left half to walk and on the right half to look around. There are buttons to jump and to pause.

Headphones help. If you get stuck, wait a little and the game gives you a hint. Your progress is saved on your computer.

| | | |
| --- | --- | --- |
| ![A night world with a glowing light](images/night.jpg) | ![A red corridor that never ends](images/corridor.jpg) | ![A room where every wall is a floor](images/six-floors.jpg) |

## What you need

- For the .exe: Windows 10 or 11, 64-bit
- A graphics card or chip that supports WebGL 2, which almost every computer from the last ten years has. On slower ones the game lowers its resolution by itself.

## How it works

The game has no 3D models or image files. The graphics card works out every pixel by sending a ray through shapes described by math. When a ray reaches a doorway it carries on in the place on the other side, even if that place is a different size or has a different "up". That is why you can see and walk straight through with no loading. The music and sounds are generated as you play too.

- `js/levels.js` describes the places and how their doors connect
- `js/shader.js` turns those descriptions into code for the graphics card
- `js/engine.js` handles walking, collisions and stepping through doors
- `js/audio.js` makes the music and sounds
- `js/main.js` runs the story, controls and menus
- `windows/` is the small program that becomes `Elsewhere.exe`

## Building the .exe yourself

With the [.NET SDK](https://dotnet.microsoft.com/download) installed:

```
dotnet build windows -c Release
```

The result is `windows/bin/Release/net462/Elsewhere.exe`. It shows the game in its own window using WebView2, the browser engine that comes with Windows 11 and most Windows 10 PCs. If it is missing, the game opens in your normal browser instead.
