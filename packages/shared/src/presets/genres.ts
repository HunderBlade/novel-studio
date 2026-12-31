import type { GenrePreset, PipelineStep } from '../types/enums.js';

export interface StyleProfile {
  hanVietLevel: 'high' | 'medium_high' | 'low' | 'very_low';
  sentenceRhythm: string;
  narrativeVoice: string;
  dialogueStyle: string;
  customNotes: string;
  samplePair?: {
    source: string;
    target: string;
  };
}

export const PROMPT_PLACEHOLDERS = [
  '{{source_lang}}',
  '{{target_lang}}',
  '{{style_profile}}',
  '{{book_bible}}',
  '{{pronoun_rules}}',
  '{{previous_summary}}',
  '{{previous_tail}}',
  '{{chapter_title}}',
  '{{chapter_content}}',
  '{{translated_content}}',
] as const;

export const GENRE_PRESET_LABELS: Record<GenrePreset, string> = {
  tien_hiep: 'Tiên hiệp',
  huyen_huyen: 'Huyền huyễn',
  do_thi: 'Đô thị',
  light_novel: 'Light Novel',
  phuong_tay: 'Phương Tây',
};

export const GENRE_STYLE_PRESETS: Record<GenrePreset, StyleProfile> = {
  tien_hiep: {
    hanVietLevel: 'high',
    sentenceRhythm: 'Nhịp câu hào sảng, trang trọng, giữ khí chất cổ phong ở cảnh chiến đấu và tu luyện.',
    narrativeVoice: 'Ngôi thứ ba cổ điển, chuẩn mực, hạn chế từ lóng hiện đại.',
    dialogueStyle: 'Xưng hô cổ: ta/ngươi, tại hạ/các hạ, sư huynh/sư đệ, tiền bối/vãn bối.',
    customNotes: 'Giữ Hán-Việt chuẩn xác cho tên chiêu thức, cảnh giới, pháp bảo, tông môn (70–85%).',
  },
  huyen_huyen: {
    hanVietLevel: 'medium_high',
    sentenceRhythm: 'Nhịp nhanh, dứt khoát trong giao tranh, giàu hình ảnh kỳ ảo khi mô tả cảnh vật.',
    narrativeVoice: 'Mạnh mẽ, sinh động, cân bằng giữa Hán-Việt và thuần Việt.',
    dialogueStyle: 'Linh hoạt theo thân phận, vẫn ưu tiên xưng hô cổ hoặc nửa cổ.',
    customNotes: 'Giữ Hán-Việt vừa phải (55–70%), tránh câu văn quá nặng nề khó đọc.',
  },
  do_thi: {
    hanVietLevel: 'low',
    sentenceRhythm: 'Nhịp tự nhiên, gãy gọn, gần gũi với văn phong đời thường Việt Nam.',
    narrativeVoice: 'Hiện đại, mượt mà, tránh lạm dụng từ Hán-Việt cũ.',
    dialogueStyle: 'Xưng hô đời thường: tôi/cậu, anh/em, ông/cháu, sếp/cậu.',
    customNotes: 'Hạn chế Hán-Việt (15–30%), chuyển nghĩa thành ngữ tự nhiên.',
  },
  light_novel: {
    hanVietLevel: 'very_low',
    sentenceRhythm: 'Trẻ trung, nhẹ nhàng, giàu sắc thái biểu cảm ở thoại và độc thoại nội tâm.',
    narrativeVoice: 'Ngôi thứ nhất hoặc thứ ba gần gũi, dễ đọc.',
    dialogueStyle: 'Phản ánh đúng cá tính nhân vật, giữ kính ngữ phù hợp ngữ cảnh Việt.',
    customNotes: 'Hán-Việt rất thấp (5–15%), không dịch thô kiểu convert.',
  },
  phuong_tay: {
    hanVietLevel: 'very_low',
    sentenceRhythm: 'Mạch lạc, trang nhã theo lối tiểu thuyết dịch phương Tây.',
    narrativeVoice: 'Tinh tế, giữ chiều sâu mô tả nội tâm và bối cảnh.',
    dialogueStyle: 'Tự nhiên: ta/ngươi (fantasy cổ) hoặc tôi/anh/cô (hiện đại).',
    customNotes: 'Hán-Việt rất thấp (5–15%), giữ tên riêng phương Tây nhất quán.',
  },
};

export const DEFAULT_PROMPT_TEMPLATES: Record<PipelineStep, string> = {
  extract: `Bạn là chuyên gia phân tích tiểu thuyết dịch từ {{source_lang}} sang {{target_lang}}.
Hãy đọc nguyên tác chương "{{chapter_title}}" và trích xuất các mục thuật ngữ mới cùng quy tắc xưng hô có hướng giữa các cặp nhân vật.

Thuật ngữ và quy tắc đã biết (không ghi đè mục locked):
{{book_bible}}
{{pronoun_rules}}

Nguyên tác:
{{chapter_content}}`,

  translate: `Bạn là dịch giả văn học chuyên nghiệp từ {{source_lang}} sang {{target_lang}}.
Yêu cầu bắt buộc:
1. Giữ nguyên tuyệt đối từng marker đoạn văn [P001], [P002], ... ở đầu mỗi đoạn. Không gộp, không tách, không bỏ sót bất kỳ đoạn nào.
2. Tuân thủ nghiêm ngặt Sổ tay truyện (Book Bible) và Quy tắc xưng hô bên dưới.
3. Không để sót chữ gốc chưa dịch, không thêm lời bình ngoài truyện.
4. Cuối bản dịch, thêm khối tóm tắt 2–4 câu theo đúng định dạng:
<<SUMMARY>>
(tóm tắt diễn biến chính của chương)
<</SUMMARY>>

Hồ sơ văn phong:
{{style_profile}}

Sổ tay truyện (Book Bible):
{{book_bible}}

Quy tắc xưng hô có hướng:
{{pronoun_rules}}

Tóm tắt chương trước:
{{previous_summary}}

Ngữ cảnh nối tiếp (CHỈ ĐỌC, KHÔNG DỊCH LẠI):
{{previous_tail}}

Tiêu đề gốc: {{chapter_title}}
Nguyên tác cần dịch:
{{chapter_content}}`,

  qa: `Bạn là biên tập viên kiểm tra chất lượng (QA) bản dịch từ {{source_lang}} sang {{target_lang}}.
Đối chiếu từng cặp đoạn [P001], [P002]... giữa nguyên tác và bản dịch dựa trên Sổ tay truyện và Quy tắc xưng hô.
Chỉ báo cáo các lỗi thực sự (term_mismatch, pronoun_drift, omission, awkward_style, untranslated) gắn đúng marker đoạn.

Sổ tay truyện:
{{book_bible}}

Quy tắc xưng hô:
{{pronoun_rules}}

Hồ sơ văn phong:
{{style_profile}}

Nguyên tác:
{{chapter_content}}

Bản dịch:
{{translated_content}}`,
};
