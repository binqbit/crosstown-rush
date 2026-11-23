# Architecture

Crosstown Rush separates **what everyone plays**, **what counts in the official standings**, and **what a player can remix**.

| Component | Responsibility |
| --- | --- |
| Daily map library | Prepares and checks maps with different route decisions, then fixes the official map before its day starts. |
| Run rules | Apply the same travel, cargo, signal, delivery, and scoring rules throughout the experience. |
| Result verification | Reconstructs a submitted route and derives its score from the official map. A legal route is not proof of who found it. |
| Daily standings and archive | Keep each day's results separate and retain the matching original map for later practice. |
| Remix workshop | Accepts bounded proposals from eligible players after a day closes, checks that they are playable, and keeps them separate from official maps and results. |

The daily map library sends one fixed map to players. A played route goes through result verification before it can enter the standings. At close, the original map and its results move into the archive. A top player can use that archived map as the starting point for a new bonus challenge, but the workshop cannot rewrite the original.
