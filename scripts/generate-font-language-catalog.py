"""Export Fontconfig orthographies; run in the API image with libfontconfig."""
import ctypes as c
import ctypes.util
import json

LANGUAGES = [
    ("ko", "한국어", "당신의 이야기를 담는 글꼴"), ("en", "영어", "The quick brown fox"),
    ("ja", "일본어", "あなたの物語を伝える文字"), ("zh-cn", "중국어 간체", "用文字讲述你的故事"),
    ("zh-tw", "중국어 번체", "用文字訴說你的故事"), ("vi", "베트남어", "Kể câu chuyện của bạn"),
    ("th", "태국어", "บอกเล่าเรื่องราวของคุณ"), ("id", "인도네시아어", "Ceritakan kisah Anda"),
    ("ar", "아랍어", "حروف تروي قصتك"), ("he", "히브리어", "אותיות שמספרות סיפור"),
    ("ru", "러시아어", "Расскажите свою историю"), ("uk", "우크라이나어", "Розкажіть свою історію"),
    ("el", "그리스어", "Γράμματα και ιστορίες"), ("hi", "힌디어", "अपनी कहानी कहें"),
    ("bn", "벵골어", "আপনার গল্প বলুন"), ("ta", "타밀어", "உங்கள் கதையைச் சொல்லுங்கள்"),
    ("te", "텔루구어", "మీ కథను చెప్పండి"), ("kn", "칸나다어", "ನಿಮ್ಮ ಕಥೆಯನ್ನು ಹೇಳಿ"),
    ("ml", "말라얄람어", "നിങ്ങളുടെ കഥ പറയൂ"), ("gu", "구자라트어", "તમારી વાર્તા કહો"),
    ("pa", "펀자브어", "ਆਪਣੀ ਕਹਾਣੀ ਦੱਸੋ"), ("si", "싱할라어", "ඔබේ කතාව කියන්න"),
    ("ur", "우르두어", "اپنی کہانی سنائیں"), ("fa", "페르시아어", "داستان خود را بگویید"),
    ("my", "미얀마어", "သင့်ဇာတ်လမ်းကိုပြောပါ"), ("km", "크메르어", "ប្រាប់រឿងរបស់អ្នក"),
    ("lo", "라오어", "ເລົ່າເລື່ອງຂອງທ່ານ"), ("de", "독일어", "Erzähle deine Geschichte"),
    ("fr", "프랑스어", "Racontez votre histoire"), ("es", "스페인어", "Cuenta tu historia"),
    ("pt", "포르투갈어", "Conte a sua história"), ("it", "이탈리아어", "Racconta la tua storia"),
    ("tr", "튀르키예어", "Hikâyeni anlat"), ("pl", "폴란드어", "Opowiedz swoją historię"),
    ("cs", "체코어", "Vyprávějte svůj příběh"), ("ro", "루마니아어", "Spune povestea ta"),
    ("hu", "헝가리어", "Meséld el a történeted"), ("sv", "스웨덴어", "Berätta din historia"),
    ("fi", "핀란드어", "Kerro tarinasi"), ("nl", "네덜란드어", "Vertel jouw verhaal"),
    ("ka", "조지아어", "მოგვიყევი შენი ამბავი"), ("hy", "아르메니아어", "Պատմիր քո պատմությունը"),
]

f = c.CDLL(ctypes.util.find_library("fontconfig"))
f.FcLangGetCharSet.argtypes = [c.c_char_p]
f.FcLangGetCharSet.restype = c.c_void_p
f.FcCharSetFirstPage.argtypes = [c.c_void_p, c.POINTER(c.c_uint32), c.POINTER(c.c_uint32)]
f.FcCharSetFirstPage.restype = c.c_uint32
f.FcCharSetNextPage.argtypes = f.FcCharSetFirstPage.argtypes
f.FcCharSetNextPage.restype = c.c_uint32
f.FcGetVersion.restype = c.c_int
entries = []
for code, label, sample in LANGUAGES:
    charset = f.FcLangGetCharSet(code.encode())
    assert charset, code
    bitmap, next_page = (c.c_uint32 * 8)(), c.c_uint32()
    page = f.FcCharSetFirstPage(charset, bitmap, c.byref(next_page))
    points = []
    while page != 0xFFFFFFFF:
        points.extend(page + i * 32 + j for i in range(8) for j in range(32) if bitmap[i] & (1 << j))
        page = f.FcCharSetNextPage(charset, bitmap, c.byref(next_page))
    # Include preview combining marks too: orthographies alone can omit marks
    # needed to render the representative sentence (e.g. Hindi vowel signs).
    points = sorted(set(points) | {ord(char) for char in sample if not char.isspace()})
    entries.append({"code": code, "label": label, "sample": sample, "codepoints": points})
print(json.dumps({"version": "font-language-coverage.v1", "source": "Fontconfig orthographies", "source_version": f.FcGetVersion(), "source_url": "https://gitlab.freedesktop.org/fontconfig/fontconfig/-/tree/2.15.0/fc-lang", "languages": entries}, ensure_ascii=False, separators=(",", ":")))
