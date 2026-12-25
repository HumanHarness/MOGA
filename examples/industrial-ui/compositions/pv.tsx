import HudChrome from '@moga/industrial-ui/hud-chrome.tsx';
import OutlineWord from '@moga/industrial-ui/outline-word.tsx';
import BootReadout from '@moga/industrial-ui/boot-readout.tsx';
import WideTitle from '@moga/industrial-ui/wide-title.tsx';
import TickerBand from '@moga/industrial-ui/ticker-band.tsx';
import SectionHead from '@moga/industrial-ui/section-head.tsx';
import ChipGrid from '@moga/industrial-ui/chip-grid.tsx';
import CutButton from '@moga/industrial-ui/cut-button.tsx';
import RecordList from '@moga/industrial-ui/record-list.tsx';
import LedgerTable from '@moga/industrial-ui/ledger-table.tsx';
import CurvePlot from '@moga/industrial-ui/curve-plot.tsx';
import ScreenCard from '@moga/industrial-ui/screen-card.tsx';
import BigWord from '@moga/industrial-ui/big-word.tsx';
import ShutterWipe from '@moga/industrial-ui/shutter-wipe.tsx';
import SwatchRow from '@moga/industrial-ui/swatch-row.tsx';
import TerminalCard from '@moga/industrial-ui/terminal-card.tsx';
import SpecTable from '@moga/industrial-ui/spec-table.tsx';

export const meta = { title: 'Industrial UI — PV' };

export default (
  <Composition id="pv" background="#F4F4F2" duration={207.3} fps={60} height={1080} seed="classic-blue" variant="tonal-spot" width={1920}>
    <Group id="boot">
      <Rect id="boot-ground" duration={9} fill="#F4F4F2" h={1080} w={1920} x={960} y={540} />
      <HudChrome
        id="boot-hud"
        duration={9}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        section="BOOT"
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <OutlineWord id="boot-word" align="right" duration={6.4} line="rgba(22,22,22,0.16)" size={330} start={2.6} x={1250} y={820} />
      <BootReadout
        id="boot-readout"
        boxH={620}
        cjkVals={['', '', '', '视频 · 动效 · MOGA']}
        duration={8.1}
        ink="#161616"
        ink2="#5C5C5C"
        labels={['NAME  名称', 'VERSION  版本', 'DATE  日期', 'FOR  用于']}
        pace={1.3}
        rule="#D9D9D6"
        start={0.9}
        tagBg="#161616"
        tagFg="#FFFFFF"
        x={520}
        y={520}
      />
    </Group>
    <Group id="title">
      <Rect id="title-ground" duration={8.7} fill="#F4F4F2" h={1080} start={9} w={1920} x={960} y={540} />
      <HudChrome
        id="title-hud"
        clock={9}
        duration={8.7}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        section="TITLE"
        start={9}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <WideTitle
        id="title-mark"
        boxH={640}
        boxW={1500}
        duration={8.55}
        frame={1}
        frameAt={4.6}
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        ink2="#5C5C5C"
        note={'纸与墨、一种强调色、切角和细线\n一套给 MOGA 视频用的部件'}
        start={9.15}
        x={860}
        y={470}
        zoom={1.1}
      />
      <TickerBand
        id="title-ticker"
        boxH={56}
        boxW={1824}
        copies={2}
        duration={3.3}
        pace={120}
        run="//  ONE ACCENT COLOUR  //  CUT CORNER = CLICKABLE  //  WIDE ENGLISH, BOLD CHINESE  //  DECORATE WITH NUMBERS  //  THIN LINES  //  SHORT, CRISP MOTION  //  ONE ACCENT COLOUR  //  CUT CORNER = CLICKABLE  //  WIDE ENGLISH, BOLD CHINESE  //  DECORATE WITH NUMBERS  //  THIN LINES  //  SHORT, CRISP MOTION  "
        start={14.4}
        x={960}
        y={1002}
      />
    </Group>
    <Group id="principles">
      <Rect id="principles-ground" duration={8.9} fill="#F4F4F2" h={1080} start={17.7} w={1920} x={960} y={540} />
      <HudChrome
        id="principles-hud"
        clock={17.7}
        duration={8.9}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={2}
        section="PRINCIPLES"
        start={17.7}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <OutlineWord
        id="pr-word"
        align="right"
        boxH={600}
        boxW={1200}
        duration={8.5}
        line="rgba(22,22,22,0.16)"
        size={520}
        start={18.1}
        word="00"
        x={1300}
        y={800}
      />
      <SectionHead
        id="pr-eyebrow"
        bodyColor="#5C5C5C"
        boxH={80}
        cn=""
        duration={8.6}
        exit="none"
        eyebrow="// DESIGN PRINCIPLES 设计原则"
        ink="#161616"
        layout="text"
        number=""
        start={18}
        title=""
        x={660}
        y={250}
      />
      <SectionHead
        id="pr-read"
        body="像一本项目的开发手册"
        bodyColor="#161616"
        bodyStyle="bold"
        cn="看起来"
        duration={8.3}
        exit="none"
        eyebrow="LOOK LIKE A MANUAL"
        ink="#161616"
        layout="text"
        mark="开发手册"
        number=""
        start={18.3}
        title=""
        x={660}
        y={440}
      />
      <SectionHead
        id="pr-run"
        body="像一台机器的操作台"
        bodyColor="#161616"
        bodyStyle="bold"
        cn="动起来"
        duration={5.5}
        exit="none"
        eyebrow="MOVE LIKE A MACHINE"
        ink="#161616"
        layout="text"
        mark="操作台"
        number=""
        start={21.1}
        title=""
        x={660}
        y={780}
      />
    </Group>
    <Group id="ch01">
      <Rect id="ch01-ground" duration={3} fill="#F4F4F2" h={1080} start={26.6} w={1920} x={960} y={540} />
      <HudChrome
        id="ch01-hud"
        chapter="01"
        clock={26.6}
        duration={3}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={2}
        section="RULES"
        start={26.6}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="ch01-head"
        body="这些规则在每一个镜头里一脉相承。"
        bodyColor="#5C5C5C"
        boxH={520}
        boxW={1500}
        cn={'为画面立下\n6 条规则'}
        duration={2.9}
        entrance="fill"
        exit="none"
        eyebrow="// CHAPTER 01 · 6 RULES"
        ink="#161616"
        layout="side"
        start={26.7}
        title="RULES"
        x={860}
        y={560}
      />
    </Group>
    <Group id="r1">
      <Rect id="r1-ground" duration={4.3} fill="#F4F4F2" h={1080} start={29.6} w={1920} x={960} y={540} />
      <HudChrome
        id="r1-hud"
        chapter="01"
        clock={29.6}
        duration={4.3}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={3}
        section="RULE 01"
        start={29.6}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="r1-head"
        body="一种强调色，只表示当前位置、可点击内容和醒目提醒。"
        bodyColor="#5C5C5C"
        boxH={640}
        boxW={800}
        duration={4.15}
        exit="none"
        eyebrow="// RULE 01 / 06"
        ink="#161616"
        mark="唯一"
        markOn="cn"
        start={29.75}
        title="ONE ACCENT COLOUR"
        x={560}
        y={470}
      />
      <ChipGrid
        id="r1-fig"
        active={[
          { at: 0, value: 0 },
          { at: 1.6, value: 0 },
          { at: 1.933333, value: 0.0926 },
          { at: 2.066667, value: 0.2541 },
          { at: 2.183333, value: 0.4962 },
          { at: 2.3, value: 0.8575 },
          { at: 2.416667, value: 1.3617 },
          { at: 2.516667, value: 1.9256 },
          { at: 2.733333, value: 3.3726 },
          { at: 2.833333, value: 3.8734 },
          { at: 2.95, value: 4.3134 },
          { at: 3.083333, value: 4.6552 },
          { at: 3.216667, value: 4.8592 },
          { at: 3.383333, value: 4.9746 },
          { at: 3.6, value: 5 },
          { at: 3.783333, value: 5 },
        ]}
        activeAt={1}
        boxH={340}
        boxW={640}
        chip="#E4E4E0"
        duration={3.8}
        ink="#161616"
        labels={['仓储', '布线', '巡检', '清单', '夜班', '草案']}
        start={30.1}
        tagBg="#161616"
        tagFg="#FFFFFF"
        x={1390}
        y={520}
      />
    </Group>
    <Group id="r2">
      <Rect id="r2-ground" duration={4.7} fill="#F4F4F2" h={1080} start={33.9} w={1920} x={960} y={540} />
      <HudChrome
        id="r2-hud"
        chapter="01"
        clock={33.9}
        duration={4.7}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={3}
        section="RULE 02"
        start={33.9}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="r2-head"
        body="可以按的块切掉一个角；不能按的保持方角。"
        bodyColor="#5C5C5C"
        boxH={640}
        boxW={800}
        cn="切角 = 可点击"
        duration={4.55}
        exit="none"
        eyebrow="// RULE 02 / 06"
        ink="#161616"
        mark="可点击"
        markOn="cn"
        number="02"
        start={34.05}
        title="CUT CORNER = CLICKABLE"
        x={560}
        y={470}
      />
      <CutButton
        id="r2-fig"
        boxH={340}
        boxW={720}
        chip="#E4E4E0"
        duration={4.2}
        ink="#161616"
        ink2="#5C5C5C"
        panel="#FFFFFF"
        pressAt={2}
        start={34.4}
        x={1370}
        y={540}
      />
    </Group>
    <Group id="r3">
      <Rect id="r3-ground" duration={4.2} fill="#F4F4F2" h={1080} start={38.6} w={1920} x={960} y={540} />
      <HudChrome
        id="r3-hud"
        chapter="01"
        clock={38.6}
        duration={4.2}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={3}
        section="RULE 03"
        start={38.6}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="r3-head"
        body="英文大写拉宽放在上面，汉字加粗放在下面。"
        bodyColor="#5C5C5C"
        boxH={640}
        boxW={800}
        cn="拉宽字母，加粗汉字"
        duration={4.05}
        exit="none"
        eyebrow="// RULE 03 / 06"
        ink="#161616"
        number="03"
        start={38.75}
        title="WIDE ENGLISH, BOLD CHINESE"
        x={560}
        y={470}
      />
      <SectionHead
        id="r3-fig"
        body="WDTH 125% / WGHT 900"
        bodyColor="#5C5C5C"
        boxH={520}
        boxW={760}
        cn="记录"
        duration={3.6}
        exit="none"
        eyebrow=""
        ink="#161616"
        layout="text"
        number=""
        start={39.2}
        title="// RECORDS"
        x={1420}
        y={470}
        zoom={1.45}
      />
    </Group>
    <Group id="r4">
      <Rect id="r4-ground" duration={4.1} fill="#F4F4F2" h={1080} start={42.8} w={1920} x={960} y={540} />
      <HudChrome
        id="r4-hud"
        chapter="01"
        clock={42.8}
        duration={4.1}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={3}
        section="RULE 04"
        start={42.8}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="r4-head"
        body="编号、日期、计数都是真实数据，就是画面的装饰。"
        bodyColor="#5C5C5C"
        boxH={640}
        boxW={800}
        cn="使用数字装饰"
        duration={3.95}
        exit="none"
        eyebrow="// RULE 04 / 06"
        ink="#161616"
        mark="数字"
        markOn="cn"
        number="04"
        start={42.95}
        title="DECORATE WITH NUMBERS"
        x={560}
        y={470}
      />
      <RecordList
        id="r4-fig"
        boxW={740}
        duration={3.7}
        ink="#161616"
        ink2="#5C5C5C"
        label="FRAME 帧数据记录"
        pace={0.45}
        rule="#D9D9D6"
        start={43.2}
        tagBg="#161616"
        tagFg="#FFFFFF"
        trace="#161616"
        x={1440}
        y={520}
      />
    </Group>
    <Group id="r5">
      <Rect id="r5-ground" duration={4.1667} fill="#F4F4F2" h={1080} start={46.9} w={1920} x={960} y={540} />
      <HudChrome
        id="r5-hud"
        chapter="01"
        clock={46.9}
        duration={4.166667}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={3}
        section="RULE 05"
        start={46.9}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="r5-head"
        body="不用阴影、发光和渐变，用 1 像素的细线分区。"
        bodyColor="#5C5C5C"
        boxH={640}
        boxW={800}
        cn="简约细线分割空间"
        duration={4.016667}
        exit="none"
        eyebrow="// RULE 05 / 06"
        ink="#161616"
        mark="细线"
        markOn="cn"
        number="05"
        start={47.05}
        title="THIN LINES"
        x={560}
        y={470}
      />
      <LedgerTable
        id="r5-fig"
        boxH={500}
        boxW={700}
        duration={3.766667}
        figs={['', '2.6 MB', '1.5 GB', '', '15.7 GB', '']}
        ink="#161616"
        ink2="#5C5C5C"
        start={47.3}
        words={['数据库', '', '', '磁盘', '', '正常']}
        x={1420}
        y={470}
      />
    </Group>
    <Group id="r6">
      <Rect id="r6-ground" duration={4.2667} fill="#F4F4F2" h={1080} start={51.07} w={1920} x={960} y={540} />
      <HudChrome
        id="r6-hud"
        chapter="01"
        clock={51.07}
        duration={4.266667}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={3}
        section="RULE 06"
        start={51.07}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="r6-head"
        body="短、硬、机械：每个动效都对应一次操作。"
        bodyColor="#5C5C5C"
        boxH={640}
        boxW={800}
        cn="干脆利落的动画"
        duration={4.116667}
        exit="none"
        eyebrow="// RULE 06 / 06"
        ink="#161616"
        mark="干脆利落"
        markOn="cn"
        number="06"
        start={51.22}
        title="SHORT, CRISP MOTION"
        x={560}
        y={470}
      />
      <CurvePlot
        id="r6-fig"
        boxH={480}
        boxW={700}
        duration={4.066667}
        ink="#161616"
        ink2="#5C5C5C"
        pace={0.15}
        paths={[
          'M0.0 204.2L4.3 178.6L8.5 155.4L12.8 134.6L17.0 116.2L21.3 100.2L25.5 86.3L29.8 74.4L34.0 64.1L38.3 55.3L42.5 47.7L46.8 41.2L51.0 35.6L55.3 30.8L59.5 26.6L63.8 23.0L68.1 19.8L72.3 17.1L76.6 14.7L80.8 12.7L85.1 10.9L89.3 9.3L93.6 8.0L97.8 6.8L102.1 5.8L106.3 4.9L110.6 4.1L114.8 3.4L119.1 2.9L123.4 2.4L127.6 1.9L131.9 1.6L136.1 1.3L140.4 1.0L144.6 0.8L148.9 0.6L153.1 0.5L157.4 0.4L161.6 0.3L165.9 0.2L170.1 0.1L174.4 0.1L178.6 0.1L182.9 0.0L187.2 0.0L191.4 0.0L195.7 0.0L199.9 0.0L204.2 0.0',
          'M0.0 204.2L4.3 204.1L8.5 203.9L12.8 203.6L17.0 203.1L21.3 202.4L25.5 201.6L29.8 200.5L34.0 199.2L38.3 197.6L42.5 195.7L46.8 193.4L51.0 190.7L55.3 187.6L59.5 183.8L63.8 179.3L68.1 173.9L72.3 167.4L76.6 159.4L80.8 149.6L85.1 137.3L89.3 122.3L93.6 105.5L97.8 88.9L102.1 74.4L106.3 62.4L110.6 52.5L114.8 44.5L119.1 37.7L123.4 32.0L127.6 27.2L131.9 23.0L136.1 19.5L140.4 16.4L144.6 13.7L148.9 11.3L153.1 9.3L157.4 7.6L161.6 6.0L165.9 4.7L170.1 3.6L174.4 2.7L178.6 1.9L182.9 1.3L187.2 0.8L191.4 0.4L195.7 0.2L199.9 0.0L204.2 0.0',
          'M0.0 204.2L4.3 188.8L8.5 172.4L12.8 155.2L17.0 137.4L21.3 119.9L25.5 103.6L29.8 89.2L34.0 76.9L38.3 66.7L42.5 58.2L46.8 51.0L51.0 45.0L55.3 39.8L59.5 35.3L63.8 31.4L68.1 28.0L72.3 25.0L76.6 22.4L80.8 20.0L85.1 17.9L89.3 16.0L93.6 14.2L97.8 12.7L102.1 11.3L106.3 10.0L110.6 8.9L114.8 7.8L119.1 6.9L123.4 6.1L127.6 5.3L131.9 4.6L136.1 4.0L140.4 3.4L144.6 2.9L148.9 2.4L153.1 2.0L157.4 1.7L161.6 1.3L165.9 1.1L170.1 0.8L174.4 0.6L178.6 0.4L182.9 0.3L187.2 0.2L191.4 0.1L195.7 0.0L199.9 0.0L204.2 0.0',
        ]}
        start={51.27}
        sz={204.17}
        x={1390}
        y={500}
      />
    </Group>
    <Group id="summary">
      <Rect id="summary-ground" duration={4.4667} fill="#F4F4F2" h={1080} start={55.33} w={1920} x={960} y={540} />
      <HudChrome
        id="sum-hud"
        chapter="01"
        clock={55.33}
        duration={4.466667}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={3}
        section="SUMMARY"
        start={55.33}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="sum-r1"
        body="使用唯一强调色"
        bodyColor="#161616"
        bodyStyle="bold"
        boxW={250}
        cn=""
        duration={4.416667}
        exit="none"
        eyebrow="ACCENT"
        ink="#161616"
        start={55.38}
        title=""
        x={310}
        y={440}
        zoom={0.55}
      />
      <SectionHead
        id="sum-r2"
        body="切角 = 可点击"
        bodyColor="#161616"
        bodyStyle="bold"
        boxW={250}
        cn=""
        duration={4.316667}
        exit="none"
        eyebrow="CUT CORNER"
        ink="#161616"
        number="02"
        start={55.48}
        title=""
        x={572}
        y={440}
        zoom={0.55}
      />
      <SectionHead
        id="sum-r3"
        body="拉宽字母，加粗汉字"
        bodyColor="#161616"
        bodyStyle="bold"
        boxW={250}
        cn=""
        duration={4.216667}
        exit="none"
        eyebrow="TYPE"
        ink="#161616"
        number="03"
        start={55.58}
        title=""
        x={834}
        y={440}
        zoom={0.55}
      />
      <SectionHead
        id="sum-r4"
        body="使用数字装饰"
        bodyColor="#161616"
        bodyStyle="bold"
        boxW={250}
        cn=""
        duration={4.116667}
        exit="none"
        eyebrow="NUMBERS"
        ink="#161616"
        number="04"
        start={55.68}
        title=""
        x={1096}
        y={440}
        zoom={0.55}
      />
      <SectionHead
        id="sum-r5"
        body="简约细线分割空间"
        bodyColor="#161616"
        bodyStyle="bold"
        boxW={250}
        cn=""
        duration={4.016667}
        exit="none"
        eyebrow="LINES"
        ink="#161616"
        number="05"
        start={55.78}
        title=""
        x={1358}
        y={440}
        zoom={0.55}
      />
      <SectionHead
        id="sum-r6"
        body="干脆利落的动画"
        bodyColor="#161616"
        bodyStyle="bold"
        boxW={250}
        cn=""
        duration={3.916667}
        exit="none"
        eyebrow="MOTION"
        ink="#161616"
        number="06"
        start={55.88}
        title=""
        x={1620}
        y={440}
        zoom={0.55}
      />
      <SectionHead
        id="sum-line"
        body="固定的设计规则，可自定义的外观……"
        bodyColor="#161616"
        bodyStyle="bold"
        boxH={140}
        boxW={1300}
        cn=""
        duration={3.566667}
        exit="none"
        eyebrow="FIXED RULES / YOUR OWN LOOK"
        ink="#161616"
        layout="text"
        number=""
        start={56.23}
        title=""
        x={760}
        y={760}
      />
    </Group>
    <Group id="ch02">
      <Rect id="ch02-ground" duration={2.8} fill="#F4F4F2" h={1080} start={59.8} w={1920} x={960} y={540} />
      <HudChrome
        id="ch02-hud"
        chapter="02"
        clock={59.8}
        duration={2.8}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={4}
        section="PAGE TYPES"
        start={59.8}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="ch02-head"
        body="读的、看的、用的：同一套部件，三种胆量。"
        bodyColor="#5C5C5C"
        boxH={520}
        boxW={1500}
        cn="三种页面类型"
        duration={2.7}
        entrance="fill"
        exit="none"
        eyebrow="// CHAPTER 02 · THREE PAGE TYPES"
        ink="#161616"
        layout="side"
        number="02"
        start={59.9}
        title="PAGE TYPES"
        x={860}
        y={560}
      />
    </Group>
    <Group id="reading">
      <Rect id="reading-ground" duration={9.4} fill="#F4F4F2" h={1080} start={62.6} w={1920} x={960} y={540} />
      <HudChrome
        id="reading-hud"
        chapter="02"
        clock={62.6}
        duration={9.4}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={4}
        section="READING"
        start={62.6}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <ScreenCard
        id="reading-screen"
        boxH={676}
        boxW={1120}
        duration={9.2}
        exit="none"
        imageH={1005}
        ink="#161616"
        label="FIG. 02-1 / TEMPLATES / READING"
        panel="#FFFFFF"
        scroll={[
          { at: 0, value: 0 },
          { at: 3, value: 0 },
          { at: 3.116667, value: 0.0258 },
          { at: 3.216667, value: 0.1653 },
          { at: 3.3, value: 0.4387 },
          { at: 3.383333, value: 0.9153 },
          { at: 3.466667, value: 1.6515 },
          { at: 3.533333, value: 2.4652 },
          { at: 3.6, value: 3.51 },
          { at: 3.666667, value: 4.8148 },
          { at: 3.733333, value: 6.4085 },
          { at: 3.8, value: 8.32 },
          { at: 3.866667, value: 10.58 },
          { at: 3.916667, value: 12.52 },
          { at: 3.95, value: 13.93 },
          { at: 3.983333, value: 15.45 },
          { at: 4.033333, value: 17.93 },
          { at: 4.066667, value: 19.72 },
          { at: 4.1, value: 21.63 },
          { at: 4.15, value: 24.71 },
          { at: 4.183333, value: 26.93 },
          { at: 4.216667, value: 29.27 },
          { at: 4.25, value: 31.74 },
          { at: 4.283333, value: 34.35 },
          { at: 4.316667, value: 37.09 },
          { at: 4.35, value: 39.98 },
          { at: 4.4, value: 44.59 },
          { at: 4.433333, value: 47.85 },
          { at: 4.466667, value: 51.27 },
          { at: 4.516667, value: 56.69 },
          { at: 4.55, value: 60.51 },
          { at: 4.583333, value: 64.5 },
          { at: 4.633333, value: 70.81 },
          { at: 4.683333, value: 77.51 },
          { at: 4.733333, value: 84.63 },
          { at: 4.783333, value: 92.16 },
          { at: 4.833333, value: 100.13 },
          { at: 4.866667, value: 105.69 },
          { at: 4.883333, value: 108.55 },
          { at: 4.916667, value: 114.42 },
          { at: 4.933333, value: 117.43 },
          { at: 4.966667, value: 123.61 },
          { at: 5.016667, value: 133.22 },
          { at: 5.05, value: 139.51 },
          { at: 5.083333, value: 145.58 },
          { at: 5.116667, value: 151.45 },
          { at: 5.15, value: 157.11 },
          { at: 5.2, value: 165.23 },
          { at: 5.233333, value: 170.4 },
          { at: 5.283333, value: 177.79 },
          { at: 5.333333, value: 184.77 },
          { at: 5.383333, value: 191.34 },
          { at: 5.433333, value: 197.51 },
          { at: 5.483333, value: 203.31 },
          { at: 5.533333, value: 208.73 },
          { at: 5.583333, value: 213.8 },
          { at: 5.633333, value: 218.52 },
          { at: 5.666667, value: 221.48 },
          { at: 5.7, value: 224.3 },
          { at: 5.733333, value: 226.98 },
          { at: 5.766667, value: 229.51 },
          { at: 5.8, value: 231.92 },
          { at: 5.833333, value: 234.2 },
          { at: 5.866667, value: 236.34 },
          { at: 5.9, value: 238.37 },
          { at: 5.933333, value: 240.28 },
          { at: 5.966667, value: 242.07 },
          { at: 6, value: 243.75 },
          { at: 6.033333, value: 245.32 },
          { at: 6.066667, value: 246.79 },
          { at: 6.1, value: 248.15 },
          { at: 6.166667, value: 250.6 },
          { at: 6.2, value: 251.68 },
          { at: 6.25, value: 253.14 },
          { at: 6.316667, value: 254.81 },
          { at: 6.35, value: 255.54 },
          { at: 6.4, value: 256.49 },
          { at: 6.483333, value: 257.76 },
          { at: 6.566667, value: 258.68 },
          { at: 6.65, value: 259.3 },
          { at: 6.75, value: 259.75 },
          { at: 6.85, value: 259.95 },
          { at: 7, value: 260 },
          { at: 9.183333, value: 260 },
        ]}
        shadow={1}
        src="media/screens/web-reading-light.jpg"
        start={62.8}
        x={700}
        y={560}
      />
      <OutlineWord
        id="reading-letter"
        boxH={200}
        boxW={200}
        duration={8.9}
        line="rgba(22,22,22,0.9)"
        size={200}
        start={63.1}
        strength={0.9}
        stroke={3}
        word="R"
        x={1440}
        y={300}
      />
      <SectionHead
        id="reading-head"
        body={'正文一栏，每行约 38 个字；\n行距宽，读着不费力；\n强调色只标当前位置和链接。'}
        bodyColor="#5C5C5C"
        boxH={440}
        boxW={520}
        cn="阅读页"
        duration={8.5}
        exit="none"
        eyebrow="// READING"
        ink="#161616"
        layout="text"
        number=""
        start={63.5}
        title=""
        x={1590}
        y={640}
      />
    </Group>
    <Group id="showcase">
      <Rect id="showcase-ground" duration={8.7333} fill="#F4F4F2" h={1080} start={72} w={1920} x={960} y={540} />
      <HudChrome
        id="showcase-hud"
        chapter="02"
        clock={72}
        duration={8.7333}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={4}
        section="SHOWCASE"
        start={72}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <ScreenCard
        id="showcase-screen"
        boxH={676}
        boxW={1120}
        duration={8.5333}
        exit="none"
        imageH={1223}
        ink="#161616"
        label="FIG. 02-2 / TEMPLATES / SHOWCASE"
        panel="#FFFFFF"
        scroll={[
          { at: 0, value: 0 },
          { at: 3, value: 0 },
          { at: 3.133333, value: 0.0385 },
          { at: 3.216667, value: 0.1653 },
          { at: 3.3, value: 0.4387 },
          { at: 3.383333, value: 0.9153 },
          { at: 3.466667, value: 1.6515 },
          { at: 3.533333, value: 2.4652 },
          { at: 3.6, value: 3.51 },
          { at: 3.666667, value: 4.8148 },
          { at: 3.733333, value: 6.4085 },
          { at: 3.8, value: 8.32 },
          { at: 3.866667, value: 10.58 },
          { at: 3.916667, value: 12.52 },
          { at: 3.95, value: 13.93 },
          { at: 3.983333, value: 15.45 },
          { at: 4.033333, value: 17.93 },
          { at: 4.066667, value: 19.72 },
          { at: 4.1, value: 21.63 },
          { at: 4.15, value: 24.71 },
          { at: 4.183333, value: 26.93 },
          { at: 4.216667, value: 29.27 },
          { at: 4.25, value: 31.74 },
          { at: 4.283333, value: 34.35 },
          { at: 4.316667, value: 37.09 },
          { at: 4.35, value: 39.98 },
          { at: 4.4, value: 44.59 },
          { at: 4.433333, value: 47.85 },
          { at: 4.466667, value: 51.27 },
          { at: 4.516667, value: 56.69 },
          { at: 4.55, value: 60.51 },
          { at: 4.583333, value: 64.5 },
          { at: 4.633333, value: 70.81 },
          { at: 4.683333, value: 77.51 },
          { at: 4.733333, value: 84.63 },
          { at: 4.783333, value: 92.16 },
          { at: 4.833333, value: 100.13 },
          { at: 4.866667, value: 105.69 },
          { at: 4.883333, value: 108.55 },
          { at: 4.916667, value: 114.42 },
          { at: 4.933333, value: 117.43 },
          { at: 4.966667, value: 123.61 },
          { at: 5.016667, value: 133.22 },
          { at: 5.05, value: 139.51 },
          { at: 5.083333, value: 145.58 },
          { at: 5.116667, value: 151.45 },
          { at: 5.15, value: 157.11 },
          { at: 5.2, value: 165.23 },
          { at: 5.233333, value: 170.4 },
          { at: 5.283333, value: 177.79 },
          { at: 5.333333, value: 184.77 },
          { at: 5.383333, value: 191.34 },
          { at: 5.433333, value: 197.51 },
          { at: 5.483333, value: 203.31 },
          { at: 5.533333, value: 208.73 },
          { at: 5.583333, value: 213.8 },
          { at: 5.633333, value: 218.52 },
          { at: 5.666667, value: 221.48 },
          { at: 5.7, value: 224.3 },
          { at: 5.733333, value: 226.98 },
          { at: 5.766667, value: 229.51 },
          { at: 5.8, value: 231.92 },
          { at: 5.833333, value: 234.2 },
          { at: 5.866667, value: 236.34 },
          { at: 5.9, value: 238.37 },
          { at: 5.933333, value: 240.28 },
          { at: 5.966667, value: 242.07 },
          { at: 6, value: 243.75 },
          { at: 6.033333, value: 245.32 },
          { at: 6.066667, value: 246.79 },
          { at: 6.1, value: 248.15 },
          { at: 6.166667, value: 250.6 },
          { at: 6.2, value: 251.68 },
          { at: 6.25, value: 253.14 },
          { at: 6.316667, value: 254.81 },
          { at: 6.35, value: 255.54 },
          { at: 6.4, value: 256.49 },
          { at: 6.483333, value: 257.76 },
          { at: 6.566667, value: 258.68 },
          { at: 6.65, value: 259.3 },
          { at: 6.75, value: 259.75 },
          { at: 6.85, value: 259.95 },
          { at: 7, value: 260 },
          { at: 8.516667, value: 260 },
        ]}
        shadow={1}
        src="media/screens/web-showcase-light.jpg"
        start={72.2}
        x={700}
        y={560}
      />
      <OutlineWord
        id="showcase-letter"
        boxH={200}
        boxW={200}
        duration={8.2333}
        line="rgba(22,22,22,0.9)"
        size={200}
        start={72.5}
        strength={0.9}
        stroke={3}
        word="S"
        x={1440}
        y={300}
      />
      <SectionHead
        id="showcase-head"
        body={'超大标题字，实心一行、空心一行；\n切角画框配斜线纹阴影；\n打开时有入场动画。'}
        bodyColor="#5C5C5C"
        boxH={440}
        boxW={520}
        cn="展示页"
        duration={7.8333}
        exit="none"
        eyebrow="// SHOWCASE"
        ink="#161616"
        layout="text"
        number=""
        start={72.9}
        title=""
        x={1590}
        y={640}
      />
    </Group>
    <Group id="console">
      <Rect id="console-ground" duration={9.0667} fill="#191919" h={1080} start={80.73} w={1920} x={960} y={540} />
      <HudChrome
        id="console-hud"
        chapter="02"
        clock={80.73}
        duration={9.066667}
        enter={0}
        frameLine="rgba(237,237,237,0.28)"
        groundLine="rgba(237,237,237,0.13)"
        hatchLine="rgba(237,237,237,0.22)"
        ink="#EDEDED"
        phase={5}
        section="CONSOLE"
        start={80.73}
        tickLine="rgba(237,237,237,0.55)"
        x={960}
        y={540}
      />
      <ScreenCard
        id="console-screen"
        boxH={676}
        boxW={1120}
        duration={8.866667}
        exit="none"
        imageH={1091}
        ink="#EDEDED"
        label="FIG. 02-3 / TEMPLATES / CONSOLE"
        panel="#222222"
        scroll={[
          { at: 0, value: 0 },
          { at: 3, value: 0 },
          { at: 3.133333, value: 0.0385 },
          { at: 3.216667, value: 0.1653 },
          { at: 3.3, value: 0.4387 },
          { at: 3.383333, value: 0.9153 },
          { at: 3.466667, value: 1.6515 },
          { at: 3.533333, value: 2.4652 },
          { at: 3.6, value: 3.51 },
          { at: 3.666667, value: 4.8148 },
          { at: 3.733333, value: 6.4085 },
          { at: 3.8, value: 8.32 },
          { at: 3.866667, value: 10.58 },
          { at: 3.916667, value: 12.52 },
          { at: 3.95, value: 13.93 },
          { at: 3.983333, value: 15.45 },
          { at: 4.033333, value: 17.93 },
          { at: 4.066667, value: 19.72 },
          { at: 4.1, value: 21.63 },
          { at: 4.15, value: 24.71 },
          { at: 4.183333, value: 26.93 },
          { at: 4.216667, value: 29.27 },
          { at: 4.25, value: 31.74 },
          { at: 4.283333, value: 34.35 },
          { at: 4.316667, value: 37.09 },
          { at: 4.35, value: 39.98 },
          { at: 4.4, value: 44.59 },
          { at: 4.433333, value: 47.85 },
          { at: 4.466667, value: 51.27 },
          { at: 4.516667, value: 56.69 },
          { at: 4.55, value: 60.51 },
          { at: 4.583333, value: 64.5 },
          { at: 4.633333, value: 70.81 },
          { at: 4.683333, value: 77.51 },
          { at: 4.733333, value: 84.63 },
          { at: 4.783333, value: 92.16 },
          { at: 4.833333, value: 100.13 },
          { at: 4.866667, value: 105.69 },
          { at: 4.883333, value: 108.55 },
          { at: 4.916667, value: 114.42 },
          { at: 4.933333, value: 117.43 },
          { at: 4.966667, value: 123.61 },
          { at: 5.016667, value: 133.22 },
          { at: 5.05, value: 139.51 },
          { at: 5.083333, value: 145.58 },
          { at: 5.116667, value: 151.45 },
          { at: 5.15, value: 157.11 },
          { at: 5.2, value: 165.23 },
          { at: 5.233333, value: 170.4 },
          { at: 5.283333, value: 177.79 },
          { at: 5.333333, value: 184.77 },
          { at: 5.383333, value: 191.34 },
          { at: 5.433333, value: 197.51 },
          { at: 5.483333, value: 203.31 },
          { at: 5.533333, value: 208.73 },
          { at: 5.583333, value: 213.8 },
          { at: 5.633333, value: 218.52 },
          { at: 5.666667, value: 221.48 },
          { at: 5.7, value: 224.3 },
          { at: 5.733333, value: 226.98 },
          { at: 5.766667, value: 229.51 },
          { at: 5.8, value: 231.92 },
          { at: 5.833333, value: 234.2 },
          { at: 5.866667, value: 236.34 },
          { at: 5.9, value: 238.37 },
          { at: 5.933333, value: 240.28 },
          { at: 5.966667, value: 242.07 },
          { at: 6, value: 243.75 },
          { at: 6.033333, value: 245.32 },
          { at: 6.066667, value: 246.79 },
          { at: 6.1, value: 248.15 },
          { at: 6.166667, value: 250.6 },
          { at: 6.2, value: 251.68 },
          { at: 6.25, value: 253.14 },
          { at: 6.316667, value: 254.81 },
          { at: 6.35, value: 255.54 },
          { at: 6.4, value: 256.49 },
          { at: 6.483333, value: 257.76 },
          { at: 6.566667, value: 258.68 },
          { at: 6.65, value: 259.3 },
          { at: 6.75, value: 259.75 },
          { at: 6.85, value: 259.95 },
          { at: 7, value: 260 },
          { at: 8.85, value: 260 },
        ]}
        shadow={1}
        src="media/screens/web-console-dark.jpg"
        start={80.93}
        x={700}
        y={560}
      />
      <OutlineWord
        id="console-letter"
        boxH={200}
        boxW={200}
        duration={8.566667}
        line="rgba(237,237,237,0.9)"
        size={200}
        start={81.23}
        strength={0.9}
        stroke={3}
        word="C"
        x={1440}
        y={300}
      />
      <SectionHead
        id="console-head"
        body={'深色顶栏，关键数字放大；\n中间一个分段圆盘；\n下面是日常用的列表和表单。'}
        bodyColor="#A3A3A3"
        boxH={440}
        boxW={520}
        cn="控制台"
        duration={8.166667}
        exit="none"
        eyebrow="// CONSOLE"
        ink="#EDEDED"
        layout="text"
        number=""
        start={81.63}
        title=""
        x={1590}
        y={640}
      />
    </Group>
    <Group id="motion">
      <Rect id="motion-ground" duration={3.4} fill="#191919" h={1080} start={89.8} w={1920} x={960} y={540} />
      <HudChrome
        id="motion-hud"
        chapter="03"
        clock={89.8}
        duration={3.4}
        enter={0}
        frameLine="rgba(237,237,237,0.28)"
        groundLine="rgba(237,237,237,0.13)"
        hatchLine="rgba(237,237,237,0.22)"
        ink="#EDEDED"
        phase={6}
        section="MOTION"
        start={89.8}
        tickLine="rgba(237,237,237,0.55)"
        x={960}
        y={540}
      />
      <BigWord
        id="motion-word"
        boxH={640}
        boxW={1640}
        cn="动效：短、硬、机械"
        duration={3.3}
        index="T-03"
        ink="#EDEDED"
        size={280}
        start={89.9}
        x={960}
        y={560}
      />
    </Group>
    <Group id="gridA">
      <Rect id="gridA-ground" duration={5.5} fill="#191919" h={1080} start={93.2} w={1920} x={960} y={540} />
      <HudChrome
        id="gridA-hud"
        chapter="03"
        clock={93.2}
        duration={5.5}
        enter={0}
        frameLine="rgba(237,237,237,0.28)"
        groundLine="rgba(237,237,237,0.13)"
        hatchLine="rgba(237,237,237,0.22)"
        ink="#EDEDED"
        phase={6}
        section="MOTION"
        start={93.2}
        tickLine="rgba(237,237,237,0.55)"
        x={960}
        y={540}
      />
      <ScreenCard
        id="gridA-c0-panel"
        boxH={300}
        boxW={520}
        duration={5.4}
        exit="none"
        ink="#161616"
        label="TICKER"
        panel="#FFFFFF"
        rec={0}
        start={93.3}
        x={340}
        y={330}
      />
      <TickerBand
        id="gridA-c0-demo"
        boxW={460}
        copies={2}
        duration={5.05}
        pace={140}
        run="//  ONE ACCENT COLOUR  //  CUT CORNER = CLICKABLE  //  WIDE ENGLISH, BOLD CHINESE  //  DECORATE WITH NUMBERS  //  THIN LINES  //  SHORT, CRISP MOTION  //  ONE ACCENT COLOUR  //  CUT CORNER = CLICKABLE  //  WIDE ENGLISH, BOLD CHINESE  //  DECORATE WITH NUMBERS  //  THIN LINES  //  SHORT, CRISP MOTION  "
        start={93.65}
        x={340}
        y={350}
      />
      <SectionHead
        id="gridA-c0-label"
        body="三色条扫过"
        bodyColor="#A3A3A3"
        boxH={70}
        boxW={520}
        cn=""
        duration={5.2}
        exit="none"
        eyebrow="TICKER"
        ink="#EDEDED"
        layout="text"
        number=""
        start={93.5}
        title=""
        x={350}
        y={530}
        zoom={0.75}
      />
      <ScreenCard
        id="gridA-c1-panel"
        boxH={300}
        boxW={520}
        duration={5.3}
        exit="none"
        ink="#161616"
        label="WORDMARK ASSEMBLY"
        panel="#FFFFFF"
        rec={0}
        start={93.4}
        x={960}
        y={330}
      />
      <WideTitle
        id="gridA-c1-demo"
        boxH={200}
        boxW={460}
        duration={4.95}
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        ink2="#5C5C5C"
        note=""
        start={93.75}
        sub="工业风格"
        subM="工业风格"
        x={960}
        y={350}
        zoom={0.36}
      />
      <SectionHead
        id="gridA-c1-label"
        body="字标拼入"
        bodyColor="#A3A3A3"
        boxH={70}
        boxW={520}
        cn=""
        duration={5.1}
        exit="none"
        eyebrow="WORDMARK ASSEMBLY"
        ink="#EDEDED"
        layout="text"
        number=""
        start={93.6}
        title=""
        x={970}
        y={530}
        zoom={0.75}
      />
      <ScreenCard
        id="gridA-c2-panel"
        boxH={300}
        boxW={520}
        duration={5.2}
        exit="none"
        ink="#161616"
        label="HIGHLIGHT"
        panel="#FFFFFF"
        rec={0}
        start={93.5}
        x={1580}
        y={330}
      />
      <SectionHead
        id="gridA-c2-demo"
        body="重点词垫上强调色"
        bodyColor="#161616"
        bodyStyle="bold"
        boxH={200}
        boxW={460}
        cn="一句话说明"
        duration={4.85}
        exit="none"
        eyebrow="// NOTE"
        ink="#161616"
        layout="text"
        mark="强调色"
        number=""
        start={93.85}
        title=""
        x={1580}
        y={350}
        zoom={0.62}
      />
      <SectionHead
        id="gridA-c2-label"
        body="荧光笔划过"
        bodyColor="#A3A3A3"
        boxH={70}
        boxW={520}
        cn=""
        duration={5}
        exit="none"
        eyebrow="HIGHLIGHT"
        ink="#EDEDED"
        layout="text"
        number=""
        start={93.7}
        title=""
        x={1590}
        y={530}
        zoom={0.75}
      />
      <ScreenCard
        id="gridA-c3-panel"
        boxH={300}
        boxW={520}
        duration={5.1}
        exit="none"
        ink="#161616"
        label="DECODE"
        panel="#FFFFFF"
        rec={0}
        start={93.6}
        x={340}
        y={750}
      />
      <BootReadout
        id="gridA-c3-demo"
        boxH={220}
        boxW={460}
        cjkVals={['', '']}
        duration={4.75}
        heading="// READOUT"
        ink="#161616"
        ink2="#5C5C5C"
        labels={['NAME  名称', 'DATE  日期']}
        pace={0.4}
        rule="#D9D9D6"
        start={93.95}
        tagBg="#161616"
        tagFg="#FFFFFF"
        tags={['01', '02']}
        vals={['industrial-ui', '2026.12.04']}
        x={340}
        y={770}
        zoom={0.42}
      />
      <SectionHead
        id="gridA-c3-label"
        body="乱码后落定"
        bodyColor="#A3A3A3"
        boxH={70}
        boxW={520}
        cn=""
        duration={4.9}
        exit="none"
        eyebrow="DECODE"
        ink="#EDEDED"
        layout="text"
        number=""
        start={93.8}
        title=""
        x={350}
        y={950}
        zoom={0.75}
      />
      <ScreenCard
        id="gridA-c4-panel"
        boxH={300}
        boxW={520}
        duration={5}
        exit="none"
        ink="#161616"
        label="CURRENT"
        panel="#FFFFFF"
        rec={0}
        start={93.7}
        x={960}
        y={750}
      />
      <ChipGrid
        id="gridA-c4-demo"
        active={0}
        boxH={190}
        boxW={440}
        chip="#E4E4E0"
        duration={4.65}
        ink="#161616"
        labels={['仓储', '布线', '巡检', '清单', '夜班', '草案']}
        numbers={['No.1', 'No.2', 'No.3', 'No.4', 'No.5', 'No.6']}
        start={94.05}
        tagBg="#161616"
        tagFg="#FFFFFF"
        x={960}
        y={770}
      />
      <SectionHead
        id="gridA-c4-label"
        body="当前块滑动"
        bodyColor="#A3A3A3"
        boxH={70}
        boxW={520}
        cn=""
        duration={4.8}
        exit="none"
        eyebrow="CURRENT"
        ink="#EDEDED"
        layout="text"
        number=""
        start={93.9}
        title=""
        x={970}
        y={950}
        zoom={0.75}
      />
      <ScreenCard
        id="gridA-c5-panel"
        boxH={300}
        boxW={520}
        duration={4.9}
        exit="none"
        ink="#161616"
        label="ROWS"
        panel="#FFFFFF"
        rec={0}
        start={93.8}
        x={1580}
        y={750}
      />
      <RecordList
        id="gridA-c5-demo"
        boxH={200}
        boxW={460}
        duration={4.55}
        ink="#161616"
        ink2="#5C5C5C"
        label="// RECORDS"
        pace={0.2}
        rule="#D9D9D6"
        start={94.15}
        tagBg="#161616"
        tagFg="#FFFFFF"
        tfinal={[]}
        tlabels={[]}
        trace="#161616"
        tunits={[]}
        tv0={0}
        tv1={0}
        tv2={0}
        tv3={0}
        x={1580}
        y={770}
        zoom={0.5}
      />
      <SectionHead
        id="gridA-c5-label"
        body="列表逐行出现"
        bodyColor="#A3A3A3"
        boxH={70}
        boxW={520}
        cn=""
        duration={4.7}
        exit="none"
        eyebrow="ROWS"
        ink="#EDEDED"
        layout="text"
        number=""
        start={94}
        title=""
        x={1590}
        y={950}
        zoom={0.75}
      />
    </Group>
    <Group id="gridB">
      <Rect id="gridB-ground" duration={5.8} fill="#191919" h={1080} start={98.7} w={1920} x={960} y={540} />
      <HudChrome
        id="gridB-hud"
        chapter="03"
        clock={98.7}
        duration={5.8}
        enter={0}
        frameLine="rgba(237,237,237,0.28)"
        groundLine="rgba(237,237,237,0.13)"
        hatchLine="rgba(237,237,237,0.22)"
        ink="#EDEDED"
        phase={6}
        section="MOTION"
        start={98.7}
        tickLine="rgba(237,237,237,0.55)"
        x={960}
        y={540}
      />
      <ScreenCard
        id="gridB-c0-panel"
        boxH={300}
        boxW={520}
        duration={5.7}
        exit="none"
        ink="#161616"
        label="PRESS"
        panel="#FFFFFF"
        rec={0}
        start={98.8}
        x={340}
        y={330}
      />
      <CutButton
        id="gridB-c0-demo"
        boxH={200}
        boxW={440}
        chip="#E4E4E0"
        duration={5.35}
        ink="#161616"
        ink2="#5C5C5C"
        panel="#FFFFFF"
        pressAt={1.2}
        start={99.15}
        x={340}
        y={350}
      />
      <SectionHead
        id="gridB-c0-label"
        body="黄色擦入，按下"
        bodyColor="#A3A3A3"
        boxH={70}
        boxW={520}
        cn=""
        duration={5.5}
        exit="none"
        eyebrow="PRESS"
        ink="#EDEDED"
        layout="text"
        number=""
        start={99}
        title=""
        x={350}
        y={530}
        zoom={0.75}
      />
      <ScreenCard
        id="gridB-c1-panel"
        boxH={300}
        boxW={520}
        duration={5.6}
        exit="none"
        ink="#161616"
        label="CURVES"
        panel="#FFFFFF"
        rec={0}
        start={98.9}
        x={960}
        y={330}
      />
      <CurvePlot
        id="gridB-c1-demo"
        bars={0}
        boxH={200}
        boxW={440}
        duration={5.25}
        ink="#161616"
        ink2="#5C5C5C"
        pace={0.15}
        paths={[
          'M0.0 100.0L2.1 87.5L4.2 76.1L6.3 65.9L8.3 56.9L10.4 49.1L12.5 42.3L14.6 36.4L16.7 31.4L18.8 27.1L20.8 23.4L22.9 20.2L25.0 17.4L27.1 15.1L29.2 13.0L31.3 11.3L33.3 9.7L35.4 8.4L37.5 7.2L39.6 6.2L41.7 5.3L43.8 4.6L45.8 3.9L47.9 3.3L50.0 2.8L52.1 2.4L54.2 2.0L56.3 1.7L58.3 1.4L60.4 1.2L62.5 1.0L64.6 0.8L66.7 0.6L68.8 0.5L70.8 0.4L72.9 0.3L75.0 0.2L77.1 0.2L79.2 0.1L81.3 0.1L83.3 0.1L85.4 0.0L87.5 0.0L89.6 0.0L91.7 0.0L93.8 0.0L95.8 0.0L97.9 0.0L100.0 0.0',
          'M0.0 100.0L2.1 100.0L4.2 99.9L6.3 99.7L8.3 99.5L10.4 99.1L12.5 98.7L14.6 98.2L16.7 97.5L18.8 96.8L20.8 95.8L22.9 94.7L25.0 93.4L27.1 91.9L29.2 90.0L31.3 87.8L33.3 85.2L35.4 82.0L37.5 78.1L39.6 73.2L41.7 67.2L43.8 59.9L45.8 51.7L47.9 43.5L50.0 36.4L52.1 30.5L54.2 25.7L56.3 21.8L58.3 18.5L60.4 15.7L62.5 13.3L64.6 11.3L66.7 9.5L68.8 8.0L70.8 6.7L72.9 5.6L75.0 4.6L77.1 3.7L79.2 3.0L81.3 2.3L83.3 1.8L85.4 1.3L87.5 0.9L89.6 0.6L91.7 0.4L93.8 0.2L95.8 0.1L97.9 0.0L100.0 0.0',
          'M0.0 100.0L2.1 92.5L4.2 84.5L6.3 76.0L8.3 67.3L10.4 58.7L12.5 50.7L14.6 43.7L16.7 37.7L18.8 32.7L20.8 28.5L22.9 25.0L25.0 22.0L27.1 19.5L29.2 17.3L31.3 15.4L33.3 13.7L35.4 12.3L37.5 11.0L39.6 9.8L41.7 8.8L43.8 7.8L45.8 7.0L47.9 6.2L50.0 5.5L52.1 4.9L54.2 4.4L56.3 3.8L58.3 3.4L60.4 3.0L62.5 2.6L64.6 2.2L66.7 1.9L68.8 1.7L70.8 1.4L72.9 1.2L75.0 1.0L77.1 0.8L79.2 0.7L81.3 0.5L83.3 0.4L85.4 0.3L87.5 0.2L89.6 0.1L91.7 0.1L93.8 0.1L95.8 0.0L97.9 0.0L100.0 0.0',
        ]}
        start={99.25}
        sz={100}
        x={960}
        y={350}
      />
      <SectionHead
        id="gridB-c1-label"
        body="曲线绘出"
        bodyColor="#A3A3A3"
        boxH={70}
        boxW={520}
        cn=""
        duration={5.4}
        exit="none"
        eyebrow="CURVES"
        ink="#EDEDED"
        layout="text"
        number=""
        start={99.1}
        title=""
        x={970}
        y={530}
        zoom={0.75}
      />
      <ScreenCard
        id="gridB-c2-panel"
        boxH={300}
        boxW={520}
        duration={5.5}
        exit="none"
        ink="#161616"
        label="SHUTTER"
        panel="#FFFFFF"
        rec={0}
        start={99}
        x={1580}
        y={330}
      />
      <ShutterWipe
        id="gridB-c2-demo"
        bars={7}
        boxH={240}
        boxW={460}
        duration={5.15}
        palette="mix"
        paperColor="#F4F4F2"
        seed={4}
        start={99.35}
        x={1580}
        y={350}
      />
      <SectionHead
        id="gridB-c2-label"
        body="快门"
        bodyColor="#A3A3A3"
        boxH={70}
        boxW={520}
        cn=""
        duration={5.3}
        exit="none"
        eyebrow="SHUTTER"
        ink="#EDEDED"
        layout="text"
        number=""
        start={99.2}
        title=""
        x={1590}
        y={530}
        zoom={0.75}
      />
      <ScreenCard
        id="gridB-c3-panel"
        boxH={300}
        boxW={520}
        duration={5.4}
        exit="none"
        ink="#161616"
        label="FILL"
        panel="#FFFFFF"
        rec={0}
        start={99.1}
        x={340}
        y={750}
      />
      <SwatchRow id="gridB-c3-demo" boxH={130} boxW={420} duration={5.05} gap={20} ink2="#5C5C5C" side={90} start={99.45} trace="#161616" x={340} y={770} />
      <SectionHead
        id="gridB-c3-label"
        body="色块灌满"
        bodyColor="#A3A3A3"
        boxH={70}
        boxW={520}
        cn=""
        duration={5.2}
        exit="none"
        eyebrow="FILL"
        ink="#EDEDED"
        layout="text"
        number=""
        start={99.3}
        title=""
        x={350}
        y={950}
        zoom={0.75}
      />
      <ScreenCard
        id="gridB-c4-panel"
        boxH={300}
        boxW={520}
        duration={5.3}
        exit="none"
        ink="#161616"
        label="TYPING"
        panel="#FFFFFF"
        rec={0}
        start={99.2}
        x={960}
        y={750}
      />
      <TerminalCard
        id="gridB-c4-demo"
        bar="#161616"
        barText="#EDEDED"
        boxH={160}
        boxW={460}
        command="moga render pv"
        cps={20}
        duration={4.95}
        ink="#161616"
        ink2="#5C5C5C"
        line="$ moga render pv"
        start={99.55}
        typeAt={0.3}
        x={960}
        y={770}
        zoom={0.42}
      />
      <SectionHead
        id="gridB-c4-label"
        body="终端输入"
        bodyColor="#A3A3A3"
        boxH={70}
        boxW={520}
        cn=""
        duration={5.1}
        exit="none"
        eyebrow="TYPING"
        ink="#EDEDED"
        layout="text"
        number=""
        start={99.4}
        title=""
        x={970}
        y={950}
        zoom={0.75}
      />
      <ScreenCard
        id="gridB-c5-panel"
        boxH={300}
        boxW={520}
        duration={5.2}
        exit="none"
        ink="#161616"
        label="NUMBERS"
        panel="#FFFFFF"
        rec={0}
        start={99.3}
        x={1580}
        y={750}
      />
      <SectionHead
        id="gridB-c5-demo"
        bodyColor="#5C5C5C"
        boxH={220}
        boxW={440}
        cn=""
        duration={4.85}
        exit="none"
        eyebrow=""
        ink="#161616"
        number="024"
        start={99.65}
        title=""
        x={1580}
        y={770}
        zoom={0.62}
      />
      <SectionHead
        id="gridB-c5-label"
        body="数字滚入"
        bodyColor="#A3A3A3"
        boxH={70}
        boxW={520}
        cn=""
        duration={5}
        exit="none"
        eyebrow="NUMBERS"
        ink="#EDEDED"
        layout="text"
        number=""
        start={99.5}
        title=""
        x={1590}
        y={950}
        zoom={0.75}
      />
    </Group>
    <Group id="theme">
      <Rect id="theme-ground" duration={5.5} fill="#191919" h={1080} start={104.5} w={1920} x={960} y={540} />
      <HudChrome
        id="theme-hud"
        chapter="03"
        clock={104.5}
        duration={5.5}
        enter={0}
        frameLine="rgba(237,237,237,0.28)"
        groundLine="rgba(237,237,237,0.13)"
        hatchLine="rgba(237,237,237,0.22)"
        ink="#EDEDED"
        phase={7}
        section="MOTION"
        start={104.5}
        tickLine="rgba(237,237,237,0.55)"
        x={960}
        y={540}
      />
      <ScreenCard
        id="theme-light"
        boxH={720}
        boxW={1200}
        duration={2.5}
        exit="none"
        imageH={1223}
        ink="#161616"
        label="FIG. 03-19 / LIGHT"
        panel="#FFFFFF"
        shadow={1}
        src="media/screens/web-showcase-light.jpg"
        start={104.6}
        x={760}
        y={540}
      />
      <ScreenCard
        id="theme-dark"
        boxH={720}
        boxW={1200}
        duration={3.1}
        exit="none"
        imageH={1223}
        ink="#EDEDED"
        label="FIG. 03-19 / DARK"
        panel="#222222"
        src="media/screens/web-showcase-dark.jpg"
        start={106.9}
        x={760}
        y={540}
      />
      <SectionHead
        id="theme-head"
        body={'两套完整的主题，\n不是简单的反色。'}
        bodyColor="#A3A3A3"
        boxH={520}
        boxW={420}
        cn="深浅色切换"
        duration={5.2}
        exit="none"
        eyebrow="// LIGHT / DARK SWITCH"
        ink="#EDEDED"
        number="19"
        start={104.8}
        title=""
        x={1690}
        y={560}
        zoom={0.8}
      />
    </Group>
    <Group id="t280">
      <Rect id="t280-ground" duration={2.8} fill="#191919" h={1080} start={110} w={1920} x={960} y={540} />
      <HudChrome
        id="t280-hud"
        chapter="03"
        clock={110}
        duration={2.8}
        enter={0}
        frameLine="rgba(237,237,237,0.28)"
        groundLine="rgba(237,237,237,0.13)"
        hatchLine="rgba(237,237,237,0.22)"
        ink="#EDEDED"
        phase={7}
        section="MOTION"
        start={110}
        tickLine="rgba(237,237,237,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="t280-head"
        body="回应一次按下：0.28 秒"
        bodyColor="#A3A3A3"
        boxH={620}
        boxW={760}
        cn="擦入"
        duration={2.7}
        exit="none"
        eyebrow="MS / 毫秒"
        ink="#EDEDED"
        number="280"
        start={110.1}
        title="WIPE"
        x={560}
        y={560}
      />
      <ScreenCard
        id="t280-panel"
        boxH={520}
        boxW={760}
        duration={2.6}
        exit="none"
        ink="#161616"
        label="FIG. 03 / WIPE"
        panel="#FFFFFF"
        start={110.2}
        x={1380}
        y={540}
      />
      <CutButton
        id="t280-demo"
        boxH={320}
        boxW={700}
        chip="#E4E4E0"
        duration={2.2}
        ink="#161616"
        ink2="#5C5C5C"
        panel="#FFFFFF"
        pressAt={1}
        start={110.6}
        x={1380}
        y={560}
      />
    </Group>
    <Group id="t450">
      <Rect id="t450-ground" duration={2.7} fill="#191919" h={1080} start={112.8} w={1920} x={960} y={540} />
      <HudChrome
        id="t450-hud"
        chapter="03"
        clock={112.8}
        duration={2.7}
        enter={0}
        frameLine="rgba(237,237,237,0.28)"
        groundLine="rgba(237,237,237,0.13)"
        hatchLine="rgba(237,237,237,0.22)"
        ink="#EDEDED"
        phase={7}
        section="MOTION"
        start={112.8}
        tickLine="rgba(237,237,237,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="t450-head"
        body="当前位置换到下一块：0.45 秒"
        bodyColor="#A3A3A3"
        boxH={620}
        boxW={760}
        cn="当前块滑动"
        duration={2.6}
        exit="none"
        eyebrow="MS / 毫秒"
        ink="#EDEDED"
        number="450"
        start={112.9}
        title="SLIDE"
        x={560}
        y={560}
      />
      <ScreenCard
        id="t450-panel"
        boxH={520}
        boxW={760}
        duration={2.5}
        exit="none"
        ink="#161616"
        label="FIG. 03 / SLIDE"
        panel="#FFFFFF"
        start={113}
        x={1380}
        y={540}
      />
      <ChipGrid
        id="t450-demo"
        active={[
          { at: 0, value: 0 },
          { at: 0.9, value: 0 },
          { at: 1.1, value: 0.0926 },
          { at: 1.183333, value: 0.2633 },
          { at: 1.25, value: 0.4962 },
          { at: 1.316667, value: 0.8372 },
          { at: 1.383333, value: 1.3069 },
          { at: 1.45, value: 1.9256 },
          { at: 1.583333, value: 3.4037 },
          { at: 1.633333, value: 3.8237 },
          { at: 1.7, value: 4.2593 },
          { at: 1.783333, value: 4.6325 },
          { at: 1.866667, value: 4.853 },
          { at: 1.966667, value: 4.9726 },
          { at: 2.083333, value: 4.9999 },
        ]}
        boxH={320}
        boxW={700}
        chip="#E4E4E0"
        duration={2.1}
        ink="#161616"
        start={113.4}
        tagBg="#161616"
        tagFg="#FFFFFF"
        x={1380}
        y={560}
      />
    </Group>
    <Group id="t360">
      <Rect id="t360-ground" duration={2.8} fill="#191919" h={1080} start={115.5} w={1920} x={960} y={540} />
      <HudChrome
        id="t360-hud"
        chapter="03"
        clock={115.5}
        duration={2.8}
        enter={0}
        frameLine="rgba(237,237,237,0.28)"
        groundLine="rgba(237,237,237,0.13)"
        hatchLine="rgba(237,237,237,0.22)"
        ink="#EDEDED"
        phase={7}
        section="MOTION"
        start={115.5}
        tickLine="rgba(237,237,237,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="t360-head"
        body="进入 0.36 秒，退出约 2/3"
        bodyColor="#A3A3A3"
        boxH={620}
        boxW={760}
        cn="快门"
        duration={2.7}
        exit="none"
        eyebrow="MS / 毫秒"
        ink="#EDEDED"
        number="360"
        start={115.6}
        title="SHUTTER"
        x={560}
        y={560}
      />
      <ScreenCard
        id="t360-panel"
        boxH={520}
        boxW={760}
        duration={2.6}
        exit="none"
        ink="#161616"
        label="FIG. 03 / SHUTTER"
        panel="#FFFFFF"
        start={115.7}
        x={1380}
        y={540}
      />
      <ShutterWipe id="t360-demo" boxH={420} boxW={700} duration={2.2} palette="mix" paperColor="#F4F4F2" seed={8} start={116.1} x={1380} y={560} />
    </Group>
    <Group id="mobile">
      <Rect id="mobile-ground" duration={11.2} fill="#F4F4F2" h={1080} start={118.3} w={1920} x={960} y={540} />
      <HudChrome
        id="mobile-hud"
        chapter="04"
        clock={118.3}
        duration={11.2}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={8}
        section="MOBILE"
        start={118.3}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="mobile-head"
        body={'按钮足够大，手指好点；\n底部标签栏，当前项亮起。'}
        bodyColor="#5C5C5C"
        boxH={620}
        boxW={560}
        cn="手机网页"
        duration={11.1}
        exit="none"
        eyebrow="// MOBILE WEB · 360–430 PX"
        ink="#161616"
        number="04"
        start={118.4}
        title="MOBILE WEB"
        x={420}
        y={560}
        zoom={0.9}
      />
      <ScreenCard
        id="mobile-p0"
        boxH={628}
        boxW={290}
        duration={10.7}
        exit="none"
        imageH={1688}
        imageW={780}
        ink="#161616"
        look="phone"
        panel="#FFFFFF"
        scroll={[
          { at: 0, value: 0 },
          { at: 4, value: 0 },
          { at: 4.1, value: 0.0444 },
          { at: 4.166667, value: 0.2058 },
          { at: 4.233333, value: 0.5646 },
          { at: 4.283333, value: 1.0109 },
          { at: 4.35, value: 1.9056 },
          { at: 4.4, value: 2.8444 },
          { at: 4.45, value: 4.05 },
          { at: 4.5, value: 5.5556 },
          { at: 4.55, value: 7.3944 },
          { at: 4.6, value: 9.6 },
          { at: 4.65, value: 12.21 },
          { at: 4.683333, value: 14.18 },
          { at: 4.716667, value: 16.36 },
          { at: 4.733333, value: 17.53 },
          { at: 4.766667, value: 20.03 },
          { at: 4.783333, value: 21.36 },
          { at: 4.816667, value: 24.21 },
          { at: 4.833333, value: 25.72 },
          { at: 4.866667, value: 28.93 },
          { at: 4.9, value: 32.4 },
          { at: 4.916667, value: 34.23 },
          { at: 4.95, value: 38.11 },
          { at: 4.966667, value: 40.15 },
          { at: 5, value: 44.44 },
          { at: 5.016667, value: 46.7 },
          { at: 5.05, value: 51.45 },
          { at: 5.083333, value: 56.51 },
          { at: 5.1, value: 59.16 },
          { at: 5.133333, value: 64.7 },
          { at: 5.166667, value: 70.58 },
          { at: 5.183333, value: 73.64 },
          { at: 5.216667, value: 80.04 },
          { at: 5.25, value: 86.81 },
          { at: 5.266667, value: 90.32 },
          { at: 5.3, value: 97.64 },
          { at: 5.333333, value: 105.35 },
          { at: 5.366667, value: 113.45 },
          { at: 5.383333, value: 117.65 },
          { at: 5.4, value: 121.96 },
          { at: 5.416667, value: 126.36 },
          { at: 5.433333, value: 130.88 },
          { at: 5.45, value: 135.49 },
          { at: 5.466667, value: 140.22 },
          { at: 5.483333, value: 145.06 },
          { at: 5.516667, value: 154.94 },
          { at: 5.533333, value: 159.78 },
          { at: 5.55, value: 164.51 },
          { at: 5.566667, value: 169.12 },
          { at: 5.583333, value: 173.64 },
          { at: 5.6, value: 178.04 },
          { at: 5.616667, value: 182.35 },
          { at: 5.633333, value: 186.55 },
          { at: 5.65, value: 190.65 },
          { at: 5.683333, value: 198.55 },
          { at: 5.716667, value: 206.06 },
          { at: 5.75, value: 213.19 },
          { at: 5.783333, value: 219.96 },
          { at: 5.816667, value: 226.36 },
          { at: 5.833333, value: 229.42 },
          { at: 5.866667, value: 235.3 },
          { at: 5.9, value: 240.84 },
          { at: 5.933333, value: 246.06 },
          { at: 5.966667, value: 250.96 },
          { at: 5.983333, value: 253.3 },
          { at: 6.016667, value: 257.74 },
          { at: 6.033333, value: 259.85 },
          { at: 6.066667, value: 263.87 },
          { at: 6.083333, value: 265.77 },
          { at: 6.116667, value: 269.37 },
          { at: 6.133333, value: 271.07 },
          { at: 6.166667, value: 274.28 },
          { at: 6.183333, value: 275.79 },
          { at: 6.216667, value: 278.64 },
          { at: 6.233333, value: 279.97 },
          { at: 6.266667, value: 282.47 },
          { at: 6.283333, value: 283.64 },
          { at: 6.316667, value: 285.82 },
          { at: 6.366667, value: 288.71 },
          { at: 6.4, value: 290.4 },
          { at: 6.433333, value: 291.91 },
          { at: 6.483333, value: 293.87 },
          { at: 6.516667, value: 294.98 },
          { at: 6.55, value: 295.95 },
          { at: 6.6, value: 297.16 },
          { at: 6.633333, value: 297.81 },
          { at: 6.666667, value: 298.35 },
          { at: 6.733333, value: 299.16 },
          { at: 6.8, value: 299.64 },
          { at: 6.883333, value: 299.93 },
          { at: 7, value: 300 },
          { at: 10.683333, value: 300 },
        ]}
        src="media/screens/app-list-light.jpg"
        start={118.8}
        x={900}
        y={540}
      />
      <ScreenCard
        id="mobile-p1"
        boxH={628}
        boxW={290}
        duration={10.6}
        exit="none"
        imageH={1688}
        imageW={780}
        ink="#161616"
        look="phone"
        panel="#FFFFFF"
        src="media/screens/app-settings-light.jpg"
        start={118.9}
        x={1230}
        y={540}
      />
      <ScreenCard
        id="mobile-p2"
        boxH={628}
        boxW={290}
        duration={10.5}
        exit="none"
        imageH={1688}
        imageW={780}
        ink="#161616"
        look="phone"
        panel="#FFFFFF"
        src="media/screens/app-states-light.jpg"
        start={119}
        x={1560}
        y={540}
      />
      <ScreenCard
        id="mobile-dialog"
        boxH={628}
        boxW={290}
        duration={3}
        exit="none"
        imageH={1688}
        imageW={780}
        ink="#161616"
        look="phone"
        panel="#FFFFFF"
        src="media/screens/app-states-dialog-light.jpg"
        start={124.8}
        x={1230}
        y={540}
      />
    </Group>
    <Group id="applight">
      <Rect id="applight-ground" duration={7.6} fill="#F4F4F2" h={1080} start={129.5} w={1920} x={960} y={540} />
      <HudChrome
        id="applight-hud"
        chapter="04"
        clock={129.5}
        duration={7.6}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={9}
        section="APP"
        start={129.5}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <Group id="applight-strip">
        <Camera
          id="camera"
          duration={7.6}
          start={129.5}
          x={[
            { at: 0, value: 960 },
            { at: 7.6, value: 1900, ease: 'inOutSine' },
          ]}
          y={540}
        />
        <ScreenCard
          id="applight-p0"
          boxH={650}
          boxW={300}
          duration={7.4}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#161616"
          look="phone"
          panel="#FFFFFF"
          src="media/screens/app-home-light.jpg"
          start={129.7}
          x={220}
          y={640}
        />
        <ScreenCard
          id="applight-p1"
          boxH={650}
          boxW={300}
          duration={7.35}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#161616"
          look="phone"
          panel="#FFFFFF"
          src="media/screens/app-list-light.jpg"
          start={129.75}
          x={560}
          y={640}
        />
        <ScreenCard
          id="applight-p2"
          boxH={650}
          boxW={300}
          duration={7.3}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#161616"
          look="phone"
          panel="#FFFFFF"
          src="media/screens/app-detail-light.jpg"
          start={129.8}
          x={900}
          y={640}
        />
        <ScreenCard
          id="applight-p3"
          boxH={650}
          boxW={300}
          duration={7.25}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#161616"
          look="phone"
          panel="#FFFFFF"
          src="media/screens/app-settings-light.jpg"
          start={129.85}
          x={1240}
          y={640}
        />
        <ScreenCard
          id="applight-p4"
          boxH={650}
          boxW={300}
          duration={7.2}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#161616"
          look="phone"
          panel="#FFFFFF"
          src="media/screens/app-sheet-light.jpg"
          start={129.9}
          x={1580}
          y={640}
        />
        <ScreenCard
          id="applight-p5"
          boxH={650}
          boxW={300}
          duration={7.15}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#161616"
          look="phone"
          panel="#FFFFFF"
          src="media/screens/app-states-light.jpg"
          start={129.95}
          x={1920}
          y={640}
        />
        <ScreenCard
          id="applight-p6"
          boxH={650}
          boxW={300}
          duration={7.1}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#161616"
          look="phone"
          panel="#FFFFFF"
          src="media/screens/app-home-light.jpg"
          start={130}
          x={2260}
          y={640}
        />
        <ScreenCard
          id="applight-p7"
          boxH={650}
          boxW={300}
          duration={7.05}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#161616"
          look="phone"
          panel="#FFFFFF"
          src="media/screens/app-list-light.jpg"
          start={130.05}
          x={2600}
          y={640}
        />
        <ScreenCard
          id="applight-p8"
          boxH={650}
          boxW={300}
          duration={7}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#161616"
          look="phone"
          panel="#FFFFFF"
          src="media/screens/app-detail-light.jpg"
          start={130.1}
          x={2940}
          y={640}
        />
        <ScreenCard
          id="applight-p9"
          boxH={650}
          boxW={300}
          duration={6.95}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#161616"
          look="phone"
          panel="#FFFFFF"
          src="media/screens/app-settings-light.jpg"
          start={130.15}
          x={3280}
          y={640}
        />
      </Group>
      <SectionHead
        id="applight-head"
        bodyColor="#5C5C5C"
        boxH={140}
        boxW={1300}
        cn="手机 App 版的界面"
        duration={7.5}
        exit="none"
        eyebrow="// APP · TEMPLATES / APP SCREENS"
        ink="#161616"
        layout="text"
        number=""
        start={129.6}
        title=""
        x={760}
        y={170}
        zoom={0.7}
      />
    </Group>
    <Group id="appdark">
      <Rect id="appdark-ground" duration={5.9} fill="#191919" h={1080} start={137.1} w={1920} x={960} y={540} />
      <HudChrome
        id="appdark-hud"
        chapter="04"
        clock={137.1}
        duration={5.9}
        enter={0}
        frameLine="rgba(237,237,237,0.28)"
        groundLine="rgba(237,237,237,0.13)"
        hatchLine="rgba(237,237,237,0.22)"
        ink="#EDEDED"
        phase={9}
        section="APP"
        start={137.1}
        tickLine="rgba(237,237,237,0.55)"
        x={960}
        y={540}
      />
      <Group id="appdark-strip">
        <Camera
          id="camera"
          duration={5.9}
          start={137.1}
          x={[
            { at: 0, value: 960 },
            { at: 5.9, value: 1900, ease: 'inOutSine' },
          ]}
          y={540}
        />
        <ScreenCard
          id="appdark-p0"
          boxH={650}
          boxW={300}
          duration={5.7}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#EDEDED"
          look="phone"
          panel="#222222"
          src="media/screens/app-home-dark.jpg"
          start={137.3}
          x={220}
          y={640}
        />
        <ScreenCard
          id="appdark-p1"
          boxH={650}
          boxW={300}
          duration={5.65}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#EDEDED"
          look="phone"
          panel="#222222"
          src="media/screens/app-list-dark.jpg"
          start={137.35}
          x={560}
          y={640}
        />
        <ScreenCard
          id="appdark-p2"
          boxH={650}
          boxW={300}
          duration={5.6}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#EDEDED"
          look="phone"
          panel="#222222"
          src="media/screens/app-detail-dark.jpg"
          start={137.4}
          x={900}
          y={640}
        />
        <ScreenCard
          id="appdark-p3"
          boxH={650}
          boxW={300}
          duration={5.55}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#EDEDED"
          look="phone"
          panel="#222222"
          src="media/screens/app-settings-dark.jpg"
          start={137.45}
          x={1240}
          y={640}
        />
        <ScreenCard
          id="appdark-p4"
          boxH={650}
          boxW={300}
          duration={5.5}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#EDEDED"
          look="phone"
          panel="#222222"
          src="media/screens/app-sheet-dark.jpg"
          start={137.5}
          x={1580}
          y={640}
        />
        <ScreenCard
          id="appdark-p5"
          boxH={650}
          boxW={300}
          duration={5.45}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#EDEDED"
          look="phone"
          panel="#222222"
          src="media/screens/app-states-dark.jpg"
          start={137.55}
          x={1920}
          y={640}
        />
        <ScreenCard
          id="appdark-p6"
          boxH={650}
          boxW={300}
          duration={5.4}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#EDEDED"
          look="phone"
          panel="#222222"
          src="media/screens/app-home-dark.jpg"
          start={137.6}
          x={2260}
          y={640}
        />
        <ScreenCard
          id="appdark-p7"
          boxH={650}
          boxW={300}
          duration={5.35}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#EDEDED"
          look="phone"
          panel="#222222"
          src="media/screens/app-list-dark.jpg"
          start={137.65}
          x={2600}
          y={640}
        />
        <ScreenCard
          id="appdark-p8"
          boxH={650}
          boxW={300}
          duration={5.3}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#EDEDED"
          look="phone"
          panel="#222222"
          src="media/screens/app-detail-dark.jpg"
          start={137.7}
          x={2940}
          y={640}
        />
        <ScreenCard
          id="appdark-p9"
          boxH={650}
          boxW={300}
          duration={5.25}
          exit="none"
          imageH={1688}
          imageW={780}
          ink="#EDEDED"
          look="phone"
          panel="#222222"
          src="media/screens/app-settings-dark.jpg"
          start={137.75}
          x={3280}
          y={640}
        />
      </Group>
      <SectionHead
        id="appdark-head"
        bodyColor="#A3A3A3"
        boxH={140}
        boxW={1300}
        cn="手机 App 版的界面"
        duration={5.8}
        exit="none"
        eyebrow="// APP · TEMPLATES / APP SCREENS"
        ink="#EDEDED"
        layout="text"
        number=""
        start={137.2}
        title=""
        x={760}
        y={170}
        zoom={0.7}
      />
    </Group>
    <Group id="presets">
      <Rect id="presets-ground" duration={8.2} fill="#F4F4F2" h={1080} start={143} w={1920} x={960} y={540} />
      <HudChrome
        id="presets-hud"
        chapter="05"
        clock={143}
        duration={8.2}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={10}
        section="APPEARANCE"
        start={143}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="presets-head"
        bodyColor="#5C5C5C"
        boxH={360}
        boxW={900}
        cn={'同一套规则\n四组预设外观'}
        duration={8.1}
        exit="none"
        eyebrow="// SAME RULES, FOUR LOOKS"
        ink="#161616"
        layout="text"
        number=""
        start={143.1}
        title=""
        x={560}
        y={290}
        zoom={0.8}
      />
      <SwatchRow id="presets-sw" boxH={180} boxW={620} duration={7.6} gap={20} ink2="#5C5C5C" start={143.6} trace="#161616" x={1300} y={250} />
      <SpecTable
        id="presets-table"
        boxW={1600}
        cn={['', '强调色', '', '', '', '', '', '纸色', '', '', '', '', '', '切角', '', '', '', '', '', '底纹', '', '', '', '', '', '动效', '', '', '', '']}
        duration={6.8}
        en={[
          'ACCENT',
          '',
          '',
          '',
          '',
          '',
          'PAPER',
          '',
          '',
          '',
          '',
          '',
          'CORNER',
          '',
          '',
          '',
          '',
          '',
          'GROUND',
          '',
          '',
          '',
          '',
          '',
          'MOTION',
          '',
          '',
          '',
          '',
          '',
        ]}
        head={['', '', '', '', '', '']}
        ink="#161616"
        ink2="#5C5C5C"
        ncols={6}
        pace={0.12}
        rowHeight={54}
        rule="#D9D9D6"
        start={144.4}
        tagBg="#161616"
        tagFg="#FFFFFF"
        tags={['01', '02', '03', '04', '05']}
        v={[
          '',
          '',
          'yellow',
          'ice',
          'amber',
          'lime',
          '',
          '',
          'neutral',
          'cool',
          'warm',
          'neutral',
          '',
          '',
          'standard',
          'tight',
          'wide',
          'standard',
          '',
          '',
          'contours',
          'grid',
          'hatch',
          'plain',
          '',
          '',
          'full',
          'calm',
          'full',
          'calm',
        ]}
        w0={220}
        w1={160}
        w2={247.8}
        w3={247.8}
        w4={247.8}
        w5={247.8}
        x={960}
        x0={96.8}
        x1={343.2}
        x2={529.6}
        x3={803.8}
        x4={1078}
        x5={1352.2}
        y={760}
        zoom={1.1}
      />
    </Group>
    <Group id="ch05">
      <Rect id="ch05-ground" duration={1.4} fill="#191919" h={1080} start={151.2} w={1920} x={960} y={540} />
      <SectionHead
        id="ch05-num"
        bodyColor="#A3A3A3"
        boxW={400}
        cn=""
        duration={1.35}
        exit="none"
        eyebrow=""
        ink="#EDEDED"
        number="05"
        start={151.25}
        title=""
        x={1000}
        y={560}
        zoom={0.5}
      />
    </Group>
    <Group id="standard">
      <Rect id="standard-ground" duration={5.4} fill="#F4F4F2" h={1080} start={152.6} w={1920} x={960} y={540} />
      <HudChrome
        id="standard-hud"
        chapter="05"
        clock={152.6}
        duration={5.4}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={11}
        section="STANDARD"
        start={152.6}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="standard-head"
        body="适合个人网站和内容站"
        bodyColor="#5C5C5C"
        boxH={420}
        boxW={860}
        cn="标准"
        duration={5.25}
        exit="none"
        eyebrow="// PRESET 01 / 04 · VARIANT = STANDARD"
        ink="#161616"
        layout="text"
        number=""
        start={152.75}
        title="STANDARD"
        x={520}
        y={380}
        zoom={0.9}
      />
      <SwatchRow
        id="standard-sw"
        boxH={110}
        boxW={110}
        colours={['#FFFA00']}
        duration={4.8}
        gap={0}
        ink2="#5C5C5C"
        labels={['yellow']}
        showNames={0}
        side={110}
        start={153.2}
        trace="#161616"
        x={680}
        y={330}
      />
      <SpecTable
        id="standard-table"
        boxH={300}
        boxW={860}
        cn={['', '强调色', '', '', '纸色', '', '', '切角', '', '', '底纹', '']}
        duration={4.5}
        en={['ACCENT', '', '', 'PAPER', '', '', 'CORNER', '', '', 'GROUND', '', '']}
        ink="#161616"
        ink2="#5C5C5C"
        numbered={0}
        pace={0.08}
        rowHeight={46}
        rule="#D9D9D6"
        start={153.5}
        tagBg="#161616"
        tagFg="#FFFFFF"
        v={['', '', 'yellow', '', '', 'neutral', '', '', 'standard', '', '', 'contours']}
        w0={220}
        w1={150}
        w2={439.6}
        x={520}
        x0={0}
        x1={245.2}
        x2={420.4}
        y={810}
        zoom={1.05}
      />
      <WideTitle
        id="standard-mark"
        boxH={380}
        boxW={900}
        duration={4.9}
        frame={1}
        frameAt={1}
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        ink2="#5C5C5C"
        line1="STANDARD"
        metaLabels={['No', 'ACCENT']}
        metaValues={['001', 'YELLOW']}
        note=""
        start={153.1}
        sub="标准"
        subM="标准"
        x={1460}
        y={400}
        zoom={0.55}
      />
      <RecordList
        id="standard-rec"
        boxH={300}
        boxW={760}
        counts={['6,380 字', '9,102 字', '4,577 字']}
        dates={['2026.10.17', '2026.10.10', '2026.10.08']}
        duration={4.5}
        ink="#161616"
        ink2="#5C5C5C"
        names={['仓储节点的布线记录', '第二阶段的设备清单', '夜班巡检路线的调整']}
        pace={0.15}
        rule="#D9D9D6"
        start={153.5}
        tagBg="#161616"
        tagFg="#FFFFFF"
        tags={['No.024', 'No.023', 'No.022']}
        tfinal={[]}
        tlabels={[]}
        trace="#161616"
        tunits={[]}
        tv0={0}
        tv1={0}
        tv2={0}
        tv3={0}
        x={1460}
        y={800}
        zoom={0.82}
      />
    </Group>
    <Group id="coldstore">
      <Rect id="coldstore-ground" duration={6} fill="#F0F3F5" h={1080} start={158} w={1920} x={960} y={540} />
      <HudChrome
        id="coldstore-hud"
        chapter="05"
        clock={158}
        duration={6}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        ground="grid"
        groundLine="rgba(22,22,22,0.07)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={11}
        section="COLDSTORE"
        signal="#7DE6FF"
        start={158}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="coldstore-head"
        body="适合数据监控、医疗和实验室"
        bodyColor="#5C5C5C"
        boxH={420}
        boxW={860}
        cn="冷库"
        duration={5.85}
        exit="none"
        eyebrow="// PRESET 02 / 04 · VARIANT = COLDSTORE"
        ink="#161616"
        layout="text"
        number=""
        signal="#7DE6FF"
        start={158.15}
        title="COLDSTORE"
        x={520}
        y={380}
        zoom={0.9}
      />
      <SwatchRow
        id="coldstore-sw"
        boxH={110}
        boxW={110}
        colours={['#7DE6FF']}
        duration={5.4}
        gap={0}
        ink2="#5C5C5C"
        labels={['ice']}
        showNames={0}
        side={110}
        start={158.6}
        trace="#161616"
        x={680}
        y={330}
      />
      <SpecTable
        id="coldstore-table"
        boxH={300}
        boxW={860}
        cn={['', '强调色', '', '', '纸色', '', '', '切角', '', '', '底纹', '']}
        duration={5.1}
        en={['ACCENT', '', '', 'PAPER', '', '', 'CORNER', '', '', 'GROUND', '', '']}
        ink="#161616"
        ink2="#5C5C5C"
        numbered={0}
        pace={0.08}
        rowHeight={46}
        rule="#D3DADF"
        signal="#7DE6FF"
        start={158.9}
        tagBg="#161616"
        tagFg="#FFFFFF"
        v={['', '', 'ice', '', '', 'cool', '', '', 'tight', '', '', 'grid']}
        w0={220}
        w1={150}
        w2={439.6}
        x={520}
        x0={0}
        x1={245.2}
        x2={420.4}
        y={810}
        zoom={1.05}
      />
      <WideTitle
        id="coldstore-mark"
        boxH={380}
        boxW={900}
        duration={5.5}
        frame={1}
        frameAt={1}
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        ink2="#5C5C5C"
        line1="COLDSTORE"
        metaLabels={['No', 'ACCENT']}
        metaValues={['002', 'ICE']}
        note=""
        signal="#7DE6FF"
        start={158.5}
        sub="冷库"
        subM="冷库"
        x={1460}
        y={400}
        zoom={0.55}
      />
      <RecordList
        id="coldstore-rec"
        boxH={300}
        boxW={760}
        counts={['6,380 字', '9,102 字', '4,577 字']}
        dates={['2026.10.17', '2026.10.10', '2026.10.08']}
        duration={5.1}
        ink="#161616"
        ink2="#5C5C5C"
        names={['仓储节点的布线记录', '第二阶段的设备清单', '夜班巡检路线的调整']}
        pace={0.15}
        rule="#D3DADF"
        signal="#7DE6FF"
        start={158.9}
        tagBg="#161616"
        tagFg="#FFFFFF"
        tags={['No.024', 'No.023', 'No.022']}
        tfinal={[]}
        tlabels={[]}
        trace="#161616"
        tunits={[]}
        tv0={0}
        tv1={0}
        tv2={0}
        tv3={0}
        x={1460}
        y={800}
        zoom={0.82}
      />
    </Group>
    <Group id="site">
      <Rect id="site-ground" duration={6.2} fill="#F3F1EA" h={1080} start={164} w={1920} x={960} y={540} />
      <HudChrome
        id="site-hud"
        chapter="05"
        clock={164}
        duration={6.2}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        ground="hatch"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={11}
        section="SITE"
        signal="#FFB31F"
        start={164}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="site-head"
        body="适合工程、制造和物流"
        bodyColor="#5C5C5C"
        boxH={420}
        boxW={860}
        cn="工地"
        duration={6.05}
        exit="none"
        eyebrow="// PRESET 03 / 04 · VARIANT = SITE"
        ink="#161616"
        layout="text"
        number=""
        signal="#FFB31F"
        start={164.15}
        title="SITE"
        x={520}
        y={380}
        zoom={0.9}
      />
      <SwatchRow
        id="site-sw"
        boxH={110}
        boxW={110}
        colours={['#FFB31F']}
        duration={5.6}
        gap={0}
        ink2="#5C5C5C"
        labels={['amber']}
        showNames={0}
        side={110}
        start={164.6}
        trace="#161616"
        x={680}
        y={330}
      />
      <SpecTable
        id="site-table"
        boxH={300}
        boxW={860}
        cn={['', '强调色', '', '', '纸色', '', '', '切角', '', '', '底纹', '']}
        duration={5.3}
        en={['ACCENT', '', '', 'PAPER', '', '', 'CORNER', '', '', 'GROUND', '', '']}
        ink="#161616"
        ink2="#5C5C5C"
        numbered={0}
        pace={0.08}
        rowHeight={46}
        rule="#DCD8CC"
        signal="#FFB31F"
        start={164.9}
        tagBg="#161616"
        tagFg="#FFFFFF"
        v={['', '', 'amber', '', '', 'warm', '', '', 'wide', '', '', 'hatch']}
        w0={220}
        w1={150}
        w2={439.6}
        x={520}
        x0={0}
        x1={245.2}
        x2={420.4}
        y={810}
        zoom={1.05}
      />
      <WideTitle
        id="site-mark"
        boxH={380}
        boxW={900}
        duration={5.7}
        frame={1}
        frameAt={1}
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        ink2="#5C5C5C"
        line1="SITE"
        metaLabels={['No', 'ACCENT']}
        metaValues={['003', 'AMBER']}
        note=""
        signal="#FFB31F"
        start={164.5}
        sub="工地"
        subM="工地"
        x={1460}
        y={400}
        zoom={0.55}
      />
      <RecordList
        id="site-rec"
        boxH={300}
        boxW={760}
        counts={['6,380 字', '9,102 字', '4,577 字']}
        dates={['2026.10.17', '2026.10.10', '2026.10.08']}
        duration={5.3}
        ink="#161616"
        ink2="#5C5C5C"
        names={['仓储节点的布线记录', '第二阶段的设备清单', '夜班巡检路线的调整']}
        pace={0.15}
        rule="#DCD8CC"
        signal="#FFB31F"
        start={164.9}
        tagBg="#161616"
        tagFg="#FFFFFF"
        tags={['No.024', 'No.023', 'No.022']}
        tfinal={[]}
        tlabels={[]}
        trace="#161616"
        tunits={[]}
        tv0={0}
        tv1={0}
        tv2={0}
        tv3={0}
        x={1460}
        y={800}
        zoom={0.82}
      />
    </Group>
    <Group id="nightshift">
      <Rect id="nightshift-ground" duration={6.1} fill="#191919" h={1080} start={170.2} w={1920} x={960} y={540} />
      <HudChrome
        id="nightshift-hud"
        chapter="05"
        clock={170.2}
        duration={6.1}
        enter={0}
        frameLine="rgba(237,237,237,0.28)"
        ground="plain"
        groundLine="rgba(237,237,237,0.13)"
        hatchLine="rgba(237,237,237,0.22)"
        ink="#EDEDED"
        phase={11}
        section="NIGHTSHIFT"
        signal="#B8FF3D"
        start={170.2}
        tickLine="rgba(237,237,237,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="nightshift-head"
        body="适合长时间盯着的运维和交易，默认深色"
        bodyColor="#A3A3A3"
        boxH={420}
        boxW={860}
        cn="夜班"
        duration={5.95}
        exit="none"
        eyebrow="// PRESET 04 / 04 · VARIANT = NIGHTSHIFT"
        ink="#EDEDED"
        layout="text"
        number=""
        signal="#B8FF3D"
        start={170.35}
        title="NIGHTSHIFT"
        x={520}
        y={380}
        zoom={0.9}
      />
      <SwatchRow
        id="nightshift-sw"
        boxH={110}
        boxW={110}
        colours={['#B8FF3D']}
        duration={5.5}
        gap={0}
        ink2="#A3A3A3"
        labels={['lime']}
        showNames={0}
        side={110}
        start={170.8}
        trace="#B8FF3D"
        x={680}
        y={330}
      />
      <SpecTable
        id="nightshift-table"
        boxH={300}
        boxW={860}
        cn={['', '强调色', '', '', '纸色', '', '', '切角', '', '', '底纹', '']}
        duration={5.2}
        en={['ACCENT', '', '', 'PAPER', '', '', 'CORNER', '', '', 'GROUND', '', '']}
        ink="#EDEDED"
        ink2="#A3A3A3"
        numbered={0}
        pace={0.08}
        rowHeight={46}
        rule="#353535"
        signal="#B8FF3D"
        start={171.1}
        tagBg="#3A3A3A"
        tagFg="#EDEDED"
        v={['', '', 'lime', '', '', 'neutral', '', '', 'standard', '', '', 'plain']}
        w0={220}
        w1={150}
        w2={439.6}
        x={520}
        x0={0}
        x1={245.2}
        x2={420.4}
        y={810}
        zoom={1.05}
      />
      <WideTitle
        id="nightshift-mark"
        boxH={380}
        boxW={900}
        duration={5.6}
        frame={1}
        frameAt={1}
        hatchLine="rgba(237,237,237,0.22)"
        ink="#EDEDED"
        ink2="#A3A3A3"
        line1="NIGHTSHIFT"
        metaLabels={['No', 'ACCENT']}
        metaValues={['004', 'LIME']}
        note=""
        signal="#B8FF3D"
        start={170.7}
        sub="夜班"
        subM="夜班"
        x={1460}
        y={400}
        zoom={0.55}
      />
      <RecordList
        id="nightshift-rec"
        boxH={300}
        boxW={760}
        counts={['6,380 字', '9,102 字', '4,577 字']}
        dates={['2026.10.17', '2026.10.10', '2026.10.08']}
        duration={5.2}
        ink="#EDEDED"
        ink2="#A3A3A3"
        names={['仓储节点的布线记录', '第二阶段的设备清单', '夜班巡检路线的调整']}
        pace={0.15}
        rule="#353535"
        signal="#B8FF3D"
        start={171.1}
        tagBg="#3A3A3A"
        tagFg="#EDEDED"
        tags={['No.024', 'No.023', 'No.022']}
        tfinal={[]}
        tlabels={[]}
        trace="#B8FF3D"
        tunits={[]}
        tv0={0}
        tv1={0}
        tv2={0}
        tv3={0}
        x={1460}
        y={800}
        zoom={0.82}
      />
    </Group>
    <Group id="four">
      <Rect id="four-ground" duration={8.4} fill="#F4F4F2" h={1080} start={176.3} w={1920} x={960} y={540} />
      <HudChrome
        id="four-hud"
        chapter="05"
        clock={176.3}
        duration={8.4}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={12}
        section="PRESETS"
        start={176.3}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <ScreenCard
        id="four-standard-bg"
        boxH={440}
        boxW={860}
        duration={8.3}
        exit="none"
        ink="#161616"
        label="PRESET 01"
        panel="#FFFFFF"
        rec={0}
        start={176.4}
        x={480}
        y={310}
      />
      <SectionHead
        id="four-standard-head"
        bodyColor="#5C5C5C"
        boxH={260}
        boxW={600}
        cn="标准"
        duration={8.1}
        exit="none"
        eyebrow="PRESET 01"
        ink="#161616"
        layout="text"
        number=""
        start={176.6}
        title="STANDARD"
        x={370}
        y={350}
        zoom={0.5}
      />
      <SwatchRow
        id="four-standard-sw"
        boxH={60}
        boxW={60}
        colours={['#FFFA00']}
        duration={7.9}
        gap={0}
        ink2="#5C5C5C"
        labels={['yellow']}
        showNames={0}
        side={60}
        start={176.8}
        trace="#161616"
        x={120}
        y={480}
      />
      <RecordList
        id="four-standard-rec"
        boxH={300}
        boxW={380}
        counts={['6,380', '9,102', '4,577']}
        dates={['10.17', '10.10', '10.08']}
        duration={7.9}
        ink="#161616"
        ink2="#5C5C5C"
        label="// RECORDS"
        names={['布线记录', '设备清单', '巡检路线']}
        pace={0.1}
        rule="#D9D9D6"
        start={176.8}
        tagBg="#161616"
        tagFg="#FFFFFF"
        tags={['No.024', 'No.023', 'No.022']}
        tfinal={[]}
        tlabels={[]}
        trace="#161616"
        tunits={[]}
        tv0={0}
        tv1={0}
        tv2={0}
        tv3={0}
        x={700}
        y={360}
        zoom={0.5}
      />
      <ScreenCard
        id="four-coldstore-bg"
        boxH={440}
        boxW={860}
        duration={8.2}
        exit="none"
        ink="#161616"
        label="PRESET 02"
        panel="#FFFFFF"
        rec={0}
        signal="#7DE6FF"
        start={176.5}
        x={1440}
        y={310}
      />
      <SectionHead
        id="four-coldstore-head"
        bodyColor="#5C5C5C"
        boxH={260}
        boxW={600}
        cn="冷库"
        duration={8}
        exit="none"
        eyebrow="PRESET 02"
        ink="#161616"
        layout="text"
        number=""
        signal="#7DE6FF"
        start={176.7}
        title="COLDSTORE"
        x={1330}
        y={350}
        zoom={0.5}
      />
      <SwatchRow
        id="four-coldstore-sw"
        boxH={60}
        boxW={60}
        colours={['#7DE6FF']}
        duration={7.8}
        gap={0}
        ink2="#5C5C5C"
        labels={['ice']}
        showNames={0}
        side={60}
        start={176.9}
        trace="#161616"
        x={1080}
        y={480}
      />
      <RecordList
        id="four-coldstore-rec"
        boxH={300}
        boxW={380}
        counts={['6,380', '9,102', '4,577']}
        dates={['10.17', '10.10', '10.08']}
        duration={7.8}
        ink="#161616"
        ink2="#5C5C5C"
        label="// RECORDS"
        names={['布线记录', '设备清单', '巡检路线']}
        pace={0.1}
        rule="#D3DADF"
        signal="#7DE6FF"
        start={176.9}
        tagBg="#161616"
        tagFg="#FFFFFF"
        tags={['No.024', 'No.023', 'No.022']}
        tfinal={[]}
        tlabels={[]}
        trace="#161616"
        tunits={[]}
        tv0={0}
        tv1={0}
        tv2={0}
        tv3={0}
        x={1660}
        y={360}
        zoom={0.5}
      />
      <ScreenCard
        id="four-site-bg"
        boxH={440}
        boxW={860}
        duration={8.1}
        exit="none"
        ink="#161616"
        label="PRESET 03"
        panel="#FFFEFA"
        rec={0}
        signal="#FFB31F"
        start={176.6}
        x={480}
        y={810}
      />
      <SectionHead
        id="four-site-head"
        bodyColor="#5C5C5C"
        boxH={260}
        boxW={600}
        cn="工地"
        duration={7.9}
        exit="none"
        eyebrow="PRESET 03"
        ink="#161616"
        layout="text"
        number=""
        signal="#FFB31F"
        start={176.8}
        title="SITE"
        x={370}
        y={850}
        zoom={0.5}
      />
      <SwatchRow
        id="four-site-sw"
        boxH={60}
        boxW={60}
        colours={['#FFB31F']}
        duration={7.7}
        gap={0}
        ink2="#5C5C5C"
        labels={['amber']}
        showNames={0}
        side={60}
        start={177}
        trace="#161616"
        x={120}
        y={980}
      />
      <RecordList
        id="four-site-rec"
        boxH={300}
        boxW={380}
        counts={['6,380', '9,102', '4,577']}
        dates={['10.17', '10.10', '10.08']}
        duration={7.7}
        ink="#161616"
        ink2="#5C5C5C"
        label="// RECORDS"
        names={['布线记录', '设备清单', '巡检路线']}
        pace={0.1}
        rule="#DCD8CC"
        signal="#FFB31F"
        start={177}
        tagBg="#161616"
        tagFg="#FFFFFF"
        tags={['No.024', 'No.023', 'No.022']}
        tfinal={[]}
        tlabels={[]}
        trace="#161616"
        tunits={[]}
        tv0={0}
        tv1={0}
        tv2={0}
        tv3={0}
        x={700}
        y={860}
        zoom={0.5}
      />
      <ScreenCard
        id="four-nightshift-bg"
        boxH={440}
        boxW={860}
        duration={8}
        exit="none"
        ink="#EDEDED"
        label="PRESET 04"
        panel="#222222"
        rec={0}
        signal="#B8FF3D"
        start={176.7}
        x={1440}
        y={810}
      />
      <SectionHead
        id="four-nightshift-head"
        bodyColor="#A3A3A3"
        boxH={260}
        boxW={600}
        cn="夜班"
        duration={7.8}
        exit="none"
        eyebrow="PRESET 04"
        ink="#EDEDED"
        layout="text"
        number=""
        signal="#B8FF3D"
        start={176.9}
        title="NIGHTSHIFT"
        x={1330}
        y={850}
        zoom={0.5}
      />
      <SwatchRow
        id="four-nightshift-sw"
        boxH={60}
        boxW={60}
        colours={['#B8FF3D']}
        duration={7.6}
        gap={0}
        ink2="#A3A3A3"
        labels={['lime']}
        showNames={0}
        side={60}
        start={177.1}
        trace="#B8FF3D"
        x={1080}
        y={980}
      />
      <RecordList
        id="four-nightshift-rec"
        boxH={300}
        boxW={380}
        counts={['6,380', '9,102', '4,577']}
        dates={['10.17', '10.10', '10.08']}
        duration={7.6}
        ink="#EDEDED"
        ink2="#A3A3A3"
        label="// RECORDS"
        names={['布线记录', '设备清单', '巡检路线']}
        pace={0.1}
        rule="#353535"
        signal="#B8FF3D"
        start={177.1}
        tagBg="#3A3A3A"
        tagFg="#EDEDED"
        tags={['No.024', 'No.023', 'No.022']}
        tfinal={[]}
        tlabels={[]}
        trace="#B8FF3D"
        tunits={[]}
        tv0={0}
        tv1={0}
        tv2={0}
        tv3={0}
        x={1660}
        y={860}
        zoom={0.5}
      />
    </Group>
    <Group id="parts">
      <Rect id="parts-ground" duration={8.3} fill="#F4F4F2" h={1080} start={184.7} w={1920} x={960} y={540} />
      <HudChrome
        id="parts-hud"
        chapter="06"
        clock={184.7}
        duration={8.3}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={12}
        section="PARTS"
        start={184.7}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="parts-head"
        bodyColor="#5C5C5C"
        boxH={160}
        boxW={1300}
        cn="一套设计规则，十七个部件"
        duration={8.2}
        exit="none"
        eyebrow="// CHAPTER 06 · WHAT IT SHIPS"
        ink="#161616"
        layout="text"
        number=""
        start={184.8}
        title=""
        x={760}
        y={190}
        zoom={0.6}
      />
      <SpecTable
        id="parts-a"
        active={[
          { at: 0, value: 0 },
          { at: 0.166667, value: 0.0659 },
          { at: 0.35, value: 0.288 },
          { at: 0.533333, value: 0.658 },
          { at: 0.733333, value: 1.213 },
          { at: 1.083333, value: 2.4827 },
          { at: 1.883333, value: 5.8599 },
          { at: 2.066667, value: 6.5263 },
          { at: 2.25, value: 7.092 },
          { at: 2.416667, value: 7.4999 },
          { at: 2.566667, value: 7.7686 },
          { at: 2.733333, value: 7.9489 },
          { at: 2.883333, value: 8 },
          { at: 7.683333, value: 8 },
        ]}
        boxH={640}
        boxW={800}
        cn={['', '画面框', '', '段落标题', '', '字标', '', '启动读数', '', '空心大字', '', '滚动条带', '', '筛选块', '', '切角按钮', '', '记录列表']}
        duration={7.7}
        en={[
          'HUD-CHROME',
          '',
          'SECTION-HEAD',
          '',
          'WIDE-TITLE',
          '',
          'BOOT-READOUT',
          '',
          'OUTLINE-WORD',
          '',
          'TICKER-BAND',
          '',
          'CHIP-GRID',
          '',
          'CUT-BUTTON',
          '',
          'RECORD-LIST',
          '',
        ]}
        ink="#161616"
        ink2="#5C5C5C"
        ncols={2}
        pace={0.32}
        rowHeight={60}
        rule="#D9D9D6"
        start={185.3}
        tagBg="#161616"
        tagFg="#FFFFFF"
        tags={['01', '02', '03', '04', '05', '06', '07', '08', '09']}
        v={['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']}
        w0={300}
        w1={376.8}
        w2={0}
        x={560}
        x0={96.8}
        x1={423.2}
        x2={0}
        y={660}
        zoom={1.1}
      />
      <SpecTable
        id="parts-b"
        active={[
          { at: 0, value: -1 },
          { at: 0.15, value: -0.9324 },
          { at: 0.316667, value: -0.7017 },
          { at: 0.483333, value: -0.3168 },
          { at: 0.65, value: 0.2065 },
          { at: 0.966667, value: 1.4996 },
          { at: 1.666667, value: 4.8276 },
          { at: 1.833333, value: 5.5122 },
          { at: 2, value: 6.092 },
          { at: 2.15, value: 6.5043 },
          { at: 2.283333, value: 6.7717 },
          { at: 2.433333, value: 6.9518 },
          { at: 2.566667, value: 7 },
          { at: 4.683333, value: 7 },
        ]}
        boxH={580}
        boxW={800}
        cn={['', '细线表格', '', '动效曲线', '', '巨字', '', '截图画框', '', '规格表', '', '色块', '', '终端', '', '快门转场']}
        duration={4.7}
        en={[
          'LEDGER-TABLE',
          '',
          'CURVE-PLOT',
          '',
          'BIG-WORD',
          '',
          'SCREEN-CARD',
          '',
          'SPEC-TABLE',
          '',
          'SWATCH-ROW',
          '',
          'TERMINAL-CARD',
          '',
          'SHUTTER-WIPE',
          '',
        ]}
        ink="#161616"
        ink2="#5C5C5C"
        ncols={2}
        pace={0.32}
        rowHeight={60}
        rule="#D9D9D6"
        start={188.3}
        tagBg="#161616"
        tagFg="#FFFFFF"
        tags={['01', '02', '03', '04', '05', '06', '07', '08']}
        v={['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']}
        w0={300}
        w1={376.8}
        w2={0}
        x={1420}
        x0={96.8}
        x1={423.2}
        x2={0}
        y={630}
        zoom={1.1}
      />
    </Group>
    <Group id="install">
      <Rect id="install-ground" duration={8.5} fill="#F4F4F2" h={1080} start={193} w={1920} x={960} y={540} />
      <HudChrome
        id="install-hud"
        chapter="06"
        clock={193}
        duration={8.5}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={13}
        section="INSTALL"
        start={193}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <SectionHead
        id="install-head"
        bodyColor="#5C5C5C"
        boxH={160}
        boxW={1300}
        cn="一条命令装好"
        duration={8.4}
        exit="none"
        eyebrow="// INSTALL · MOGA HUB / CLI / MCP"
        ink="#161616"
        layout="text"
        number=""
        start={193.1}
        title=""
        x={760}
        y={260}
        zoom={0.7}
      />
      <TerminalCard
        id="install-term"
        bar="#161616"
        barText="#EDEDED"
        boxH={640}
        boxW={1600}
        duration={7.9}
        ink="#161616"
        ink2="#5C5C5C"
        outs={['✓ industrial-ui   已导入 17 个部件和一份指南']}
        quote="“做成工业风格。”"
        start={193.6}
        typeAt={0.6}
        x={960}
        y={680}
        zoom={1.35}
      />
    </Group>
    <Group id="end">
      <Rect id="end-ground" duration={5.8} fill="#F4F4F2" h={1080} start={201.5} w={1920} x={960} y={540} />
      <HudChrome
        id="end-hud"
        chapter="07"
        clock={201.5}
        duration={5.8}
        enter={0}
        frameLine="rgba(22,22,22,0.28)"
        groundLine="rgba(22,22,22,0.13)"
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        phase={13}
        section="END"
        start={201.5}
        tickLine="rgba(22,22,22,0.55)"
        x={960}
        y={540}
      />
      <WideTitle
        id="end-mark"
        boxH={700}
        boxW={1500}
        credits={'风格规则改编自 hhikr 的开源 UI skill（代码与规则可自由使用），与任何游戏及其开发商无关。\n字体：Saira（SIL Open Font License）。'}
        duration={5.65}
        hatchLine="rgba(22,22,22,0.22)"
        ink="#161616"
        ink2="#5C5C5C"
        note=""
        start={201.65}
        url="hub.trymoga.app · @moga/industrial-ui"
        x={860}
        y={520}
        zoom={1.15}
      />
    </Group>
    <ShutterWipe
      id="cut-boot"
      bars={11}
      duration={0.9}
      hold={0}
      labelColor="#161616"
      palette="accent"
      panelLabel="#161616"
      paperColor="#F4F4F2"
      seed={2}
      slab="#FFFA00"
      start={8.55}
      style="sweep"
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-title"
      bars={11}
      duration={1}
      hold={0.18}
      label="00   //   DESIGN PRINCIPLES   设计原则"
      paperColor="#F4F4F2"
      seed={3}
      start={17.2}
      style="blinds"
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-ch01"
      bars={11}
      duration={0.9}
      hold={0.18}
      label="01"
      labelColor="#161616"
      palette="accent"
      panelLabel="#161616"
      paperColor="#F4F4F2"
      seed={4}
      slab="#FFFA00"
      start={26.15}
      style="panel"
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-r2"
      bars={11}
      duration={0.9}
      hold={0.18}
      label="RULE 02   //   CUT CORNER = CLICKABLE"
      paperColor="#F4F4F2"
      seed={5}
      start={33.45}
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-r3"
      bars={11}
      direction="right"
      duration={0.9}
      hold={0.18}
      label="RULE 03   //   WIDE ENGLISH, BOLD CHINESE"
      paperColor="#F4F4F2"
      seed={6}
      start={38.15}
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-r4"
      bars={11}
      duration={0.9}
      hold={0.18}
      label="RULE 04   //   DECORATE WITH NUMBERS"
      paperColor="#F4F4F2"
      seed={7}
      start={42.35}
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-r5"
      bars={11}
      direction="right"
      duration={0.9}
      hold={0.18}
      label="RULE 05   //   THIN LINES"
      paperColor="#F4F4F2"
      seed={8}
      start={46.45}
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-r6"
      bars={11}
      duration={0.9}
      hold={0.18}
      label="RULE 06   //   SHORT, CRISP MOTION"
      paperColor="#F4F4F2"
      seed={9}
      start={50.616667}
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-sum"
      bars={11}
      direction="right"
      duration={0.9}
      hold={0.18}
      label="SUMMARY   //   小结"
      paperColor="#F4F4F2"
      seed={9}
      start={54.883333}
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-ch02"
      bars={11}
      duration={1}
      hold={0.18}
      label="02   //   PAGE TYPES   三种页面类型"
      paperColor="#F4F4F2"
      seed={13}
      start={59.3}
      style="blinds"
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-showcase"
      bars={11}
      duration={0.9}
      hold={0.18}
      label="02-2   //   SHOWCASE   展示页"
      paperColor="#F4F4F2"
      seed={15}
      start={71.55}
      x={960}
      y={540}
    />
    <ShutterWipe id="cut-console" bars={11} duration={1} hold={0.18} paperColor="#F4F4F2" seed={17} start={80.233333} style="iris" x={960} y={540} />
    <ShutterWipe
      id="cut-motion"
      bars={11}
      duration={0.9}
      hold={0.18}
      label="03"
      labelColor="#161616"
      palette="accent"
      panelLabel="#161616"
      paperColor="#F4F4F2"
      seed={19}
      slab="#FFFA00"
      start={92.75}
      style="panel"
      x={960}
      y={540}
    />
    <ShutterWipe id="cut-mobile" bars={11} duration={1} hold={0.18} paperColor="#F4F4F2" seed={23} start={117.8} style="iris" x={960} y={540} />
    <ShutterWipe id="cut-appdark" bars={11} duration={1} hold={0.18} paperColor="#F4F4F2" seed={29} start={136.6} style="iris" x={960} y={540} />
    <ShutterWipe
      id="cut-presets"
      bars={11}
      duration={0.9}
      hold={0.18}
      label="05   //   APPEARANCE   外观"
      paperColor="#F4F4F2"
      seed={30}
      start={142.55}
      x={960}
      y={540}
    />
    <ShutterWipe id="cut-ch05" bars={11} direction="right" duration={0.9} hold={0.18} paperColor="#F4F4F2" seed={31} start={150.75} x={960} y={540} />
    <ShutterWipe
      id="cut-coldstore"
      bars={11}
      duration={0.9}
      hold={0.18}
      label="PRESET 02   //   COLDSTORE"
      labelColor="#161616"
      palette="accent"
      panelLabel="#161616"
      paperColor="#F0F3F5"
      seed={40}
      signal="#7DE6FF"
      slab="#7DE6FF"
      start={157.55}
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-site"
      bars={11}
      duration={0.9}
      hold={0.18}
      label="PRESET 03   //   SITE"
      labelColor="#161616"
      palette="accent"
      panelLabel="#161616"
      paperColor="#F3F1EA"
      seed={35}
      signal="#FFB31F"
      slab="#FFB31F"
      start={163.55}
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-nightshift"
      bars={11}
      duration={0.9}
      hold={0.18}
      label="PRESET 04   //   NIGHTSHIFT"
      labelColor="#161616"
      palette="accent"
      panelLabel="#161616"
      paperColor="#F4F4F2"
      seed={41}
      signal="#B8FF3D"
      slab="#B8FF3D"
      start={169.75}
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-four"
      bars={11}
      duration={0.9}
      hold={0.18}
      label="4 LOOKS   //   四组外观"
      paperColor="#F4F4F2"
      seed={41}
      start={175.85}
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-partsin"
      bars={11}
      direction="right"
      duration={0.9}
      hold={0.18}
      label="06   //   PARTS   部件"
      paperColor="#F4F4F2"
      seed={42}
      start={184.25}
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-parts"
      bars={11}
      duration={0.9}
      hold={0.18}
      label="INSTALL   //   安装"
      paperColor="#F4F4F2"
      seed={43}
      start={192.55}
      x={960}
      y={540}
    />
    <ShutterWipe
      id="cut-end"
      bars={11}
      duration={0.9}
      hold={0}
      labelColor="#161616"
      palette="accent"
      panelLabel="#161616"
      paperColor="#F4F4F2"
      seed={44}
      slab="#FFFA00"
      start={201.05}
      style="sweep"
      x={960}
      y={540}
    />
  </Composition>
);
