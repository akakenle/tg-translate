/**
 * 边收边解析模型输出里的 <t id="1">译文</t>。
 *
 * 模型偶尔会漏写结束标签、加上代码块围栏，或者先把草稿写在 <think> 里，都要能认出来。
 */
const OPEN = /<t\s(?:[^<>]*\s)?id\s*=\s*["'“”]?([\w-]+)["'“”]?(?:\s[^<>]*)?>/i;
const CLOSE = /<\/t\s*>/i;
/** 只有空白或看不见的字符（有的模型用它代替「不会翻」），等于没翻。 */
const BLANK = /^[\s\p{Default_Ignorable_Code_Point}]*$/u;
/** 有些本机模型把思考过程写在正文开头，里面可能有译文草稿。 */
const THINKING = /^\s*<think(?:ing)?>/i;
/** 整个思考过程。只认结尾的标签：开头那个可能在提示词模板里，回复里看不到。 */
const THOUGHTS = /^[\s\S]*<\/think(?:ing)?>/i;
/** 缓冲区末尾可能是半个标签，留着等下一段。 */
const PARTIAL_TAIL = 48;

export class TagParser {
  private buffer = '';
  private current: string | null = null;
  /** 正在思考，里面的草稿不能交出去。null：开头还没收全，看不出来。 */
  private thinking: boolean | null = null;
  private readonly found = new Map<string, string>();

  /** @param onItem 同一个编号可能交出两次：思考的开头没有标签时，前一次交出的其实是草稿，以后一次为准 */
  constructor(private readonly ids: ReadonlySet<string>, private readonly onItem: (id: string, text: string) => void) {}

  push(piece: string): void {
    this.buffer += piece;
    this.drain(false);
  }

  /**
   * @param complete 模型是自己说完的（而不是被长度上限截断）：最后一条没写结束标签也算数
   * @returns 解析到的全部译文
   */
  end(complete: boolean): Map<string, string> {
    this.drain(true);
    if(this.current !== null && complete) this.emit(this.buffer);
    return this.found;
  }

  private drain(final: boolean): void {
    const rest = this.buffer.replace(THOUGHTS, '');
    if(rest.length < this.buffer.length) {
      this.buffer = rest;
      this.current = null;
      this.found.clear();
      this.thinking = null;
    }
    if(this.thinking === null) {
      if(!final && '<thinking>'.startsWith(this.buffer.trimStart().toLowerCase())) return;
      this.thinking = THINKING.test(this.buffer);
    }
    if(this.thinking) {
      this.buffer = this.buffer.slice(-PARTIAL_TAIL);
      return;
    }
    for(;;) {
      if(this.current === null) {
        const open = OPEN.exec(this.buffer);
        if(!open) {
          if(!final) this.buffer = this.buffer.slice(-PARTIAL_TAIL);
          return;
        }
        this.current = open[1]!;
        this.buffer = this.buffer.slice(open.index + open[0].length);
      }
      const close = CLOSE.exec(this.buffer);
      const next = OPEN.exec(this.buffer);
      if(close && (!next || close.index < next.index)) {
        this.emit(this.buffer.slice(0, close.index));
        this.buffer = this.buffer.slice(close.index + close[0].length);
      } else if(next) {
        // 漏了结束标签，下一条已经开始
        this.emit(this.buffer.slice(0, next.index));
        this.buffer = this.buffer.slice(next.index);
      } else {
        return;
      }
    }
  }

  private emit(raw: string): void {
    const id = this.current!;
    this.current = null;
    const text = raw.replace(/^\s*\n|\n\s*$/g, '').trim();
    if(BLANK.test(text) || !this.ids.has(id) || this.found.has(id)) return;
    this.found.set(id, text);
    this.onItem(id, text);
  }
}

/** 「抱歉，我不能翻译这条消息」这类话。只用来检查没写标签的回复，正常译文不会经过这里。 */
const EXCUSE = new RegExp([
  /\b(?:can(?:no|['’])t|unable to|won['’]t|not able to)\b[^.!?\n]{0,60}\b(?:translat|assist|comply|fulfil|help (?:you )?with (?:that|this|translat))/,
  /\bas an ai\b/,
  /(?:无法|不能|不便|没办法)(?:为您|为你|帮您|帮你|替您|替你|继续|直接|进行|对此)*(?:翻译|协助|提供(?:翻译|译文|帮助|协助))/,
  /(?:無法|不能|不便|沒辦法)(?:為您|為你|幫您|幫你|替您|替你|繼續|直接|進行|對此)*(?:翻譯|協助|提供(?:翻譯|譯文|幫助|協助))/,
  /翻訳[^。\n]{0,12}(?:できません|いたしかねます)/,
  /번역[^.\n]{0,12}(?:수 없|어렵습니다)/
].map((re) => re.source).join('|'), 'i');
export const isExcuse = (reply: string): boolean => EXCUSE.test(reply);

/** 去掉思考过程、代码块围栏和标签，剩下的正文。 */
export function plainAnswer(reply: string): string {
  const answer = reply.replace(THOUGHTS, '');
  if(THINKING.test(answer)) return '';
  const text = answer
  .replace(/^\s*```\w*\n([\s\S]*?)\n```\s*$/, '$1')
  .replace(/<\/?[tm]\b[^>]*>/gi, '')
  .trim();
  return BLANK.test(text) ? '' : text;
}

/** 整理好的背景，写在 <note> 里。没有，或者写了不止一份、分不清要哪份，就返回空。 */
export function noteIn(reply: string): string {
  const answer = reply.replace(THOUGHTS, '');
  const notes = THINKING.test(answer) ? [] : [...answer.matchAll(/<note>((?:(?!<\/?note>)[\s\S])*)<\/note>/gi)];
  return notes.length === 1 ? plainAnswer(notes[0]![1]!) : '';
}

/** 只翻一条、模型又没写对标签时，从整段回复里取出译文。分不清哪些是译文就返回空：把整段对话贴在一条消息下面，比没有译文更糟。 */
export function onlyAnswer(reply: string, original: string): string {
  const text = plainAnswer(reply);
  const blocks = reply.replace(THOUGHTS, '').match(/<[tm]\b[^>]*>/gi)?.length ?? 0;
  const isJson = (s: string) => /^\s*\[?\s*\{/.test(s);
  const lines = (s: string) => s.split('\n').filter((l) => l.trim()).length;
  return blocks > 1 || (isJson(text) && !isJson(original)) || lines(text) > lines(original) * 2 + 1 ? '' : text;
}
