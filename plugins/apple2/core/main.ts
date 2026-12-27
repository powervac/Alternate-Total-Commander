// The Apple II of this plugin: the parts of apple2js (MIT, Will Scullin and contributors) that the page needs. Built with core/build.js.
import { Apple2 } from 'js/apple2';
import DiskII from 'js/cards/disk2';
import LanguageCard from 'js/cards/langcard';
import SmartPort from 'js/cards/smartport';
import { initGamepad } from 'js/ui/gamepad';
import { systemRom, characterRom, bootRom, moreRom } from 'appleroms';

interface Setup { canvas: HTMLCanvasElement; system: Uint8Array; font: Uint8Array; disk: Uint8Array; diskMore: Uint8Array; e: boolean; enhanced: boolean; onWrite: () => void }

async function create(o: Setup) {
    systemRom.start = 0x100 - o.system.length / 256;
    systemRom.data = o.system;
    characterRom.set(o.font);
    bootRom.set(o.disk);
    moreRom.set(o.diskMore);
    const machine = new Apple2({ canvas: o.canvas, gl: false, rom: '', characterRom: '', e: o.e, enhanced: o.enhanced, tick: () => { /* nothing */ } });
    await machine.ready;
    const cpu = machine.getCPU(), io = machine.getIO();
    const lights = { driveLight() { /* none */ }, label() { /* none */ }, dirty(_drive: number, dirty: boolean) { if (dirty) o.onWrite(); } };
    const drive = new DiskII(io, lights, 16);
    io.setSlot(6, drive);
    // the motor turns for a second after the last byte, so what counts is that a program reads or writes: 0.3 s without it and the game runs at its own speed
    let last = -1e9;
    const real = drive.ioSwitch.bind(drive);
    drive.ioSwitch = (off: number, val?: number) => { if ((off & 0x0f) < 0x08 || (off & 0x0f) > 0x0b) last = cpu.getCycles(); return real(off, val); };
    machine.loading = () => { const gone = cpu.getCycles() - last; return gone >= 0 && gone < 300000; };
    if (!o.e) {
        const card = new LanguageCard(machine.getROM());
        io.setSlot(0, card);
        cpu.addPageHandler(card);
    }
    initGamepad();
    return { machine, cpu, io, drive, newHardDisk() { const card = new SmartPort(cpu, null, { block: true }); io.setSlot(7, card); return card; } };
}
(window as unknown as Record<string, unknown>).createApple2 = create;
