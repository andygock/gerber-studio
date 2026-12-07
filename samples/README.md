# BeagleBone Black fabrication samples

These 13 Cadence Allegro RS-274X films come from the BeagleBoard.org BeagleBone Black open-hardware project. The file headers identify the Rev C no-logo board layout and the 1 April 2021 export. This is a subset of the upstream manufacturing directory. Gerber Studio uses it for repeatable import load benchmarks. [Upstream project](https://github.com/beagleboard/beaglebone-black) · [Manufacturing files](https://github.com/beagleboard/beaglebone-black/tree/master/MFG)

| Files | Artwork |
| --- | --- |
| `lyr1.art`–`lyr6.art` | Copper layers |
| `smc.art`, `sms.art` | Solder mask |
| `spc.art`, `sps.art` | Solder paste |
| `tslk.art`, `bslk.art` | Silkscreen |
| `fab.art` | Fabrication drawing |
| `BeagleBone Black_PCB_RevC_no_logo_210401-1-6.drl` | Enhanced Excellon top-to-bottom drill file |
| `nc_param.txt` | Drill export settings confirming absolute 2:5 inch coordinates |

Run `pnpm bench:load` from the repository root for the four-layer benchmark or `pnpm bench:load --full` for all 13 films. In Gerber Studio, open the `.drl` alongside the `.art` files to view the drill hits at their original board coordinates. See [benchmark options](../CONTRIBUTING.md#import-load-benchmark) and the [sample licence and attribution](LICENSE.md).
