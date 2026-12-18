/** 교육박람회 EMS 드롭다운 표기와 순서를 보존한다. */
/** EMS에서 사용한 국가 코드와 입력값. 두 코드가 같은 경우도 발신번호별 선택지를 유지한다. */
const countryEntries: ReadonlyArray<readonly [string, string]> = [
  ["가나 +233", "GH"], ["가봉 +241", "GA"], ["가이아나 +592", "GY"], ["감비아 +220", "GM"],
  ["건지섬 +441481", "GG"], ["과들루프 +590", "GP"], ["과테말라 +502", "GT"], ["괌 +1671", "GU"],
  ["그레나다 +1473", "GD"], ["그리스 +30", "GR"], ["그린란드 +299", "GL"], ["기니 +224", "GN"],
  ["기니비사우 +245", "GW"], ["나미비아 +264", "NA"], ["나우루 +674", "NR"], ["나이지리아 +234", "NG"],
  ["남극 +672", "AQ"], ["남수단 +211", "SS"], ["남아프리카 공화국 +27", "ZA"], ["네덜란드 +31", "NL"],
  ["네팔 +977", "NP"], ["노르웨이 +47", "NO"], ["노퍽섬 +6723", "NF"], ["누벨칼레도니 +687", "NC"],
  ["뉴질랜드 +64", "NZ"], ["니우에 +683", "NU"], ["니제르 +227", "NE"], ["니카라과 +505", "NI"],
  ["대만 +886", "TW"], ["대한민국 +82", "KR"], ["덴마크 +45", "DK"], ["도미니카 공화국 +1809", "DO"],
  ["도미니카 공화국 +1829", "DO"], ["도미니카 연방 +1767", "DM"], ["독일 +49", "DE"], ["동티모르 +670", "TL"],
  ["라오스 +856", "LA"], ["라이베리아 +231", "LR"], ["라트비아 +371", "LV"], ["러시아 +7", "RU"],
  ["레바논 +961", "LB"], ["레소토 +266", "LS"], ["레위니옹 +262", "RE"], ["루마니아 +40", "RO"],
  ["룩셈부르크 +352", "LU"], ["르완다 +250", "RW"], ["리비아 +218", "LY"], ["리투아니아 +370", "LT"],
  ["리히텐슈타인 +423", "LI"], ["마다가스카르 +261", "MG"], ["마르티니크 +596", "MQ"], ["마셜 제도 +692", "MH"],
  ["마요트 +269", "YT"], ["마카오 +853", "MO"], ["말라위 +265", "MW"], ["말레이시아 +60", "MY"],
  ["말리 +223", "ML"], ["맨섬 +441624", "IM"], ["멕시코 +52", "MX"], ["모나코 +377", "MC"],
  ["모로코 +212", "MA"], ["모리셔스 +230", "MU"], ["모리타니 +222", "MR"], ["모잠비크 +258", "MZ"],
  ["몬테네그로 +382", "ME"], ["몬트세랫 +1664", "MS"], ["몰도바 +373", "MD"], ["몰디브 +960", "MV"],
  ["몰타 +356", "MT"], ["몽골 +976", "MN"], ["미국 +1", "US"], ["미국령 군소 제도 +1", "UM"],
  ["미국령 버진아일랜드 +1340", "VI"], ["미얀마 +95", "MM"], ["미크로네시아 연방 +691", "FM"], ["바누아투 +678", "VU"],
  ["바레인 +973", "BH"], ["바베이도스 +1246", "BB"], ["바티칸 시국 +379", "VA"], ["바하마 +1242", "BS"],
  ["방글라데시 +880", "BD"], ["버뮤다 +1441", "BM"], ["베냉 +229", "BJ"], ["베네수엘라 +58", "VE"],
  ["베트남 +84", "VN"], ["벨기에 +32", "BE"], ["벨라루스 +375", "BY"], ["벨리즈 +501", "BZ"],
  ["보네르섬 +5997", "BQ"], ["보스니아 헤르체고비나 +387", "BA"], ["보츠와나 +267", "BW"], ["볼리비아 +591", "BO"],
  ["부룬디 +257", "BI"], ["부르키나파소 +226", "BF"], ["부베섬 +47", "BV"], ["부탄 +975", "BT"],
  ["북마리아나 제도 +1670", "MP"], ["북마케도니아 +389", "MK"], ["불가리아 +359", "BG"], ["브라질 +55", "BR"],
  ["브루나이 +673", "BN"], ["사모아 +685", "WS"], ["사우디아라비아 +966", "SA"], ["사우스조지아 사우스샌드위치 제도 +500", "GS"],
  ["산마리노 +378", "SM"], ["상투메 프린시페 +239", "ST"], ["생마르탱 +590", "MF"], ["생바르텔레미 +590", "BL"],
  ["생피에르 미클롱 +508", "PM"], ["서사하라 +212", "EH"], ["세네갈 +221", "SN"], ["세르비아 +381", "RS"],
  ["세이셸 +248", "SC"], ["세인트루시아 +1758", "LC"], ["세인트빈센트 그레나딘 +1784", "VC"], ["세인트키츠 네비스 +1869", "KN"],
  ["세인트헬레나 +290", "SH"], ["소말리아 +252", "SO"], ["솔로몬 제도 +677", "SB"], ["수단 +249", "SD"],
  ["수리남 +597", "SR"], ["스리랑카 +94", "LK"], ["스발바르 얀마옌 +4779", "SJ"], ["스웨덴 +46", "SE"],
  ["스위스 +41", "CH"], ["스페인 +34", "ES"], ["슬로바키아 +421", "SK"], ["슬로베니아 +386", "SI"],
  ["시리아 +963", "SY"], ["시에라리온 +232", "SL"], ["신트마르턴 +1721", "SX"], ["싱가포르 +65", "SG"],
  ["아랍에미리트 +971", "AE"], ["아루바 +297", "AW"], ["아르메니아 +374", "AM"], ["아르헨티나 +54", "AR"],
  ["아메리칸사모아 +1684", "AS"], ["아이슬란드 +354", "IS"], ["아이티 +509", "HT"], ["아일랜드 +353", "IE"],
  ["아제르바이잔 +994", "AZ"], ["아프가니스탄 +93", "AF"], ["안도라 +376", "AD"], ["알바니아 +355", "AL"],
  ["알제리 +213", "DZ"], ["앙골라 +244", "AO"], ["앤티가 바부다 +1268", "AG"], ["앵귈라 +1264", "AI"],
  ["에리트레아 +291", "ER"], ["에스와티니 +268", "SZ"], ["에스토니아 +372", "EE"], ["에콰도르 +593", "EC"],
  ["에티오피아 +251", "ET"], ["엘살바도르 +503", "SV"], ["영국 +44", "GB"], ["영국령 버진아일랜드 +1284", "VG"],
  ["영국령 인도양 지역 +246", "IO"], ["예멘 +967", "YE"], ["오만 +968", "OM"], ["오스트레일리아 +61", "AU"],
  ["오스트리아 +43", "AT"], ["온두라스 +504", "HN"], ["올란드제도 +35818", "AX"], ["왈리스 푸투나 +681", "WF"],
  ["요르단 +962", "JO"], ["우간다 +256", "UG"], ["우루과이 +598", "UY"], ["우즈베키스탄 +998", "UZ"],
  ["우크라이나 +380", "UA"], ["이라크 +964", "IQ"], ["이란 +98", "IR"], ["이스라엘 +972", "IL"],
  ["이집트 +20", "EG"], ["이탈리아 +39", "IT"], ["인도 +91", "IN"], ["인도네시아 +62", "ID"],
  ["일본 +81", "JP"], ["자메이카 +1876", "JM"], ["잠비아 +260", "ZM"], ["저지섬 +441534", "JE"],
  ["적도 기니 +240", "GQ"], ["조선민주주의인민공화국 +850", "KP"], ["조지아 +995", "GE"], ["중국 +86", "CN"],
  ["중앙아프리카 공화국 +236", "CF"], ["지부티 +253", "DJ"], ["지브롤터 +350", "GI"], ["짐바브웨 +263", "ZW"],
  ["차드 +235", "TD"], ["체코 +420", "CZ"], ["칠레 +56", "CL"], ["카메룬 +237", "CM"],
  ["카보베르데 +238", "CV"], ["카자흐스탄 +7", "KZ"], ["카타르 +974", "QA"], ["캄보디아 +855", "KH"],
  ["캐나다 +1", "CA"], ["케냐 +254", "KE"], ["케이맨 제도 +1345", "KY"], ["코모로 +269", "KM"],
  ["코소보 +383", "XK"], ["코스타리카 +506", "CR"], ["코코스 제도 +61", "CC"], ["코트디부아르 +225", "CI"],
  ["콜롬비아 +57", "CO"], ["콩고 공화국 +242", "CG"], ["콩고 민주 공화국 +243", "CD"], ["쿠바 +53", "CU"],
  ["쿠웨이트 +965", "KW"], ["쿡 제도 +682", "CK"], ["퀴라소 +5999", "CW"], ["크로아티아 +385", "HR"],
  ["크리스마스섬 +61", "CX"], ["키르기스스탄 +996", "KG"], ["키리바시 +686", "KI"], ["키프로스 +357", "CY"],
  ["타지키스탄 +992", "TJ"], ["탄자니아 +255", "TZ"], ["태국 +66", "TH"], ["터크스 케이커스 제도 +1649", "TC"],
  ["토고 +228", "TG"], ["토켈라우 +690", "TK"], ["통가 +676", "TO"], ["투르크메니스탄 +993", "TM"],
  ["투발루 +688", "TV"], ["튀니지 +216", "TN"], ["튀르키예 +90", "TR"], ["트리니다드 토바고 +1868", "TT"],
  ["파나마 +507", "PA"], ["파라과이 +595", "PY"], ["파키스탄 +92", "PK"], ["파푸아뉴기니 +675", "PG"],
  ["팔라우 +680", "PW"], ["팔레스타인 +970", "PS"], ["페로 제도 +298", "FO"], ["페루 +51", "PE"],
  ["포르투갈 +351", "PT"], ["포클랜드 제도 +500", "FK"], ["폴란드 +48", "PL"], ["푸에르토리코 +1787", "PR"],
  ["푸에르토리코 +1939", "PR"], ["프랑스 +33", "FR"], ["프랑스령 기아나 +594", "GF"], ["프랑스령 남방 및 남극 지역 +262", "TF"],
  ["프랑스령 폴리네시아 +689", "PF"], ["피지 +679", "FJ"], ["핀란드 +358", "FI"], ["필리핀 +63", "PH"],
  ["핏케언 제도 +64", "PN"], ["허드 맥도널드 제도 +672", "HM"], ["헝가리 +36", "HU"], ["홍콩 +852", "HK"],
];

const countryCodes = /* @__PURE__ */ new Map(countryEntries);
export const RESIDENCE_COUNTRIES: readonly string[] = /* @__PURE__ */ countryEntries.map(([value]) => value);

export const KOREA_RESIDENCE = "대한민국 +82";
export const RESIDENCE_SEPARATOR = " / ";

export const RESIDENCE_REGIONS: ReadonlyMap<string, readonly string[]> = /* @__PURE__ */ new Map([
  ["서울특별시", ["강남구", "강동구", "강북구", "강서구", "관악구", "광진구", "구로구", "금천구", "노원구", "도봉구", "동대문구", "동작구", "마포구", "서대문구", "서초구", "성동구", "성북구", "송파구", "양천구", "영등포구", "용산구", "은평구", "종로구", "중구", "중랑구"]],
  ["부산광역시", ["강서구", "금정구", "기장군", "남구", "동구", "동래구", "부산진구", "북구", "사상구", "사하구", "서구", "수영구", "연제구", "영도구", "중구", "해운대구"]],
  ["대구광역시", ["남구", "달서구", "달성군", "동구", "북구", "서구", "수성구", "중구"]],
  ["인천광역시", ["강화군", "계양구", "남구", "남동구", "동구", "부평구", "서구", "연수구", "옹진군", "중구"]],
  ["광주광역시", ["광산구", "남구", "동구", "북구", "서구"]],
  ["대전광역시", ["대덕구", "동구", "서구", "유성구", "중구"]],
  ["울산광역시", ["울주군", "남구", "동구", "북구", "중구"]],
  ["세종특별자치시", ["가람동", "고운동", "금남면", "나성동", "다정동", "대평동", "도담동", "반곡동", "보람동", "부강면", "새롬동", "소담동", "소정면", "아름동", "어진동", "연기면", "연동면", "연서면", "장군면", "전동면", "전의면", "조치원읍", "종촌동", "한솔동"]],
  ["경기도", ["가평군", "고양시", "과천시", "광명시", "광주시", "구리시", "군포시", "김포시", "남양주시", "동두천시", "부천시", "성남시", "수원시", "시흥시", "안산", "안성시", "안양시", "양주시", "양평군", "여주시", "연천군", "오산시", "용인시", "의왕시", "의정부시", "이천시", "파주시", "평택시", "포천시", "하남시", "화성시"]],
  ["강원도", ["강릉시", "고성군", "동해시", "삼척시", "속초시", "양구군", "양양군", "영월군", "원주시", "인제군", "정선군", "철원군", "춘천시", "태백시", "평창군", "홍천군", "화천군", "횡성군"]],
  ["충청북도", ["괴산군", "단양군", "보은군", "영동군", "옥천군", "음성군", "제천시", "증평군", "진천군", "청주시", "충주시"]],
  ["충청남도", ["계룡시", "공주시", "금산군", "논산시", "당진시", "보령시", "부여군", "서산시", "서천군", "아산시", "예산군", "천안시", "청양군", "태안군", "홍성군"]],
  ["전라북도", ["고창군", "군산시", "김제시", "남원시", "무주군", "부안군", "순창군", "완주군", "익산시", "임실군", "장수군", "전주시", "정읍시", "진안군"]],
  ["전라남도", ["강진군", "고흥군", "곡성군", "광양시", "구례군", "나주시", "담양군", "목포시", "무안군", "보성군", "순천시", "신안군", "여수시", "영광군", "영암군", "완도군", "장성군", "장흥군", "진도군", "함평군", "해남군", "화순군"]],
  ["경상북도", ["경산시", "경주시", "고령군", "구미시", "군위군", "김천시", "문경시", "봉화군", "상주시", "성주군", "안동시", "영덕군", "영양군", "영주시", "영천시", "예천군", "울릉군", "울진군", "의성군", "청도군", "칠곡군", "포항시"]],
  ["경상남도", ["거제시", "거창군", "고성군", "김해시", "남해군", "밀양시", "사천시", "산청군", "양산시", "의령군", "진주시", "합천군", "창녕군", "창원시", "통영시", "하동군", "함안군", "함양군"]],
  ["제주특별자치도", ["서귀포시", "제주시"]],
]);

// 영문 표시만 바꾼다. 기존 한국어 응답값과 EMS의 지역 분류는 그대로 저장한다.
const englishAreas = /* @__PURE__ */ new Map<string, string>([
  ["서울특별시", "Seoul"], ["강남구", "Gangnam-gu"], ["강동구", "Gangdong-gu"], ["강북구", "Gangbuk-gu"],
  ["강서구", "Gangseo-gu"], ["관악구", "Gwanak-gu"], ["광진구", "Gwangjin-gu"], ["구로구", "Guro-gu"],
  ["금천구", "Geumcheon-gu"], ["노원구", "Nowon-gu"], ["도봉구", "Dobong-gu"], ["동대문구", "Dongdaemun-gu"],
  ["동작구", "Dongjak-gu"], ["마포구", "Mapo-gu"], ["서대문구", "Seodaemun-gu"], ["서초구", "Seocho-gu"],
  ["성동구", "Seongdong-gu"], ["성북구", "Seongbuk-gu"], ["송파구", "Songpa-gu"], ["양천구", "Yangcheon-gu"],
  ["영등포구", "Yeongdeungpo-gu"], ["용산구", "Yongsan-gu"], ["은평구", "Eunpyeong-gu"], ["종로구", "Jongno-gu"],
  ["중구", "Jung-gu"], ["중랑구", "Jungnang-gu"], ["부산광역시", "Busan"], ["금정구", "Geumjeong-gu"],
  ["기장군", "Gijang-gun"], ["남구", "Nam-gu"], ["동구", "Dong-gu"], ["동래구", "Dongnae-gu"],
  ["부산진구", "Busanjin-gu"], ["북구", "Buk-gu"], ["사상구", "Sasang-gu"], ["사하구", "Saha-gu"],
  ["서구", "Seo-gu"], ["수영구", "Suyeong-gu"], ["연제구", "Yeonje-gu"], ["영도구", "Yeongdo-gu"],
  ["해운대구", "Haeundae-gu"], ["대구광역시", "Daegu"], ["달서구", "Dalseo-gu"], ["달성군", "Dalseong-gun"],
  ["수성구", "Suseong-gu"], ["인천광역시", "Incheon"], ["강화군", "Ganghwa-gun"], ["계양구", "Gyeyang-gu"],
  ["남동구", "Namdong-gu"], ["부평구", "Bupyeong-gu"], ["연수구", "Yeonsu-gu"], ["옹진군", "Ongjin-gun"],
  ["광주광역시", "Gwangju"], ["광산구", "Gwangsan-gu"], ["대전광역시", "Daejeon"], ["대덕구", "Daedeok-gu"],
  ["유성구", "Yuseong-gu"], ["울산광역시", "Ulsan"], ["울주군", "Ulju-gun"], ["세종특별자치시", "Sejong"],
  ["가람동", "Garam-dong"], ["고운동", "Goun-dong"], ["금남면", "Geumnam-myeon"], ["나성동", "Naseong-dong"],
  ["다정동", "Dajeong-dong"], ["대평동", "Daepyeong-dong"], ["도담동", "Dodam-dong"], ["반곡동", "Bangok-dong"],
  ["보람동", "Boram-dong"], ["부강면", "Bugang-myeon"], ["새롬동", "Saerom-dong"], ["소담동", "Sodam-dong"],
  ["소정면", "Sojeong-myeon"], ["아름동", "Areum-dong"], ["어진동", "Eojin-dong"], ["연기면", "Yeongi-myeon"],
  ["연동면", "Yeondong-myeon"], ["연서면", "Yeonseo-myeon"], ["장군면", "Janggun-myeon"], ["전동면", "Jeondong-myeon"],
  ["전의면", "Jeonui-myeon"], ["조치원읍", "Jochiwon-eup"], ["종촌동", "Jongchon-dong"], ["한솔동", "Hansol-dong"],
  ["경기도", "Gyeonggi-do"], ["가평군", "Gapyeong-gun"], ["고양시", "Goyang-si"], ["과천시", "Gwacheon-si"],
  ["광명시", "Gwangmyeong-si"], ["광주시", "Gwangju-si"], ["구리시", "Guri-si"], ["군포시", "Gunpo-si"],
  ["김포시", "Gimpo-si"], ["남양주시", "Namyangju-si"], ["동두천시", "Dongducheon-si"], ["부천시", "Bucheon-si"],
  ["성남시", "Seongnam-si"], ["수원시", "Suwon-si"], ["시흥시", "Siheung-si"], ["안산", "Ansan"],
  ["안성시", "Anseong-si"], ["안양시", "Anyang-si"], ["양주시", "Yangju-si"], ["양평군", "Yangpyeong-gun"],
  ["여주시", "Yeoju-si"], ["연천군", "Yeoncheon-gun"], ["오산시", "Osan-si"], ["용인시", "Yongin-si"],
  ["의왕시", "Uiwang-si"], ["의정부시", "Uijeongbu-si"], ["이천시", "Icheon-si"], ["파주시", "Paju-si"],
  ["평택시", "Pyeongtaek-si"], ["포천시", "Pocheon-si"], ["하남시", "Hanam-si"], ["화성시", "Hwaseong-si"],
  ["강원도", "Gangwon-do"], ["강릉시", "Gangneung-si"], ["고성군", "Goseong-gun"], ["동해시", "Donghae-si"],
  ["삼척시", "Samcheok-si"], ["속초시", "Sokcho-si"], ["양구군", "Yanggu-gun"], ["양양군", "Yangyang-gun"],
  ["영월군", "Yeongwol-gun"], ["원주시", "Wonju-si"], ["인제군", "Inje-gun"], ["정선군", "Jeongseon-gun"],
  ["철원군", "Cheorwon-gun"], ["춘천시", "Chuncheon-si"], ["태백시", "Taebaek-si"], ["평창군", "Pyeongchang-gun"],
  ["홍천군", "Hongcheon-gun"], ["화천군", "Hwacheon-gun"], ["횡성군", "Hoengseong-gun"], ["충청북도", "Chungcheongbuk-do"],
  ["괴산군", "Goesan-gun"], ["단양군", "Danyang-gun"], ["보은군", "Boeun-gun"], ["영동군", "Yeongdong-gun"],
  ["옥천군", "Okcheon-gun"], ["음성군", "Eumseong-gun"], ["제천시", "Jecheon-si"], ["증평군", "Jeungpyeong-gun"],
  ["진천군", "Jincheon-gun"], ["청주시", "Cheongju-si"], ["충주시", "Chungju-si"], ["충청남도", "Chungcheongnam-do"],
  ["계룡시", "Gyeryong-si"], ["공주시", "Gongju-si"], ["금산군", "Geumsan-gun"], ["논산시", "Nonsan-si"],
  ["당진시", "Dangjin-si"], ["보령시", "Boryeong-si"], ["부여군", "Buyeo-gun"], ["서산시", "Seosan-si"],
  ["서천군", "Seocheon-gun"], ["아산시", "Asan-si"], ["예산군", "Yesan-gun"], ["천안시", "Cheonan-si"],
  ["청양군", "Cheongyang-gun"], ["태안군", "Taean-gun"], ["홍성군", "Hongseong-gun"], ["전라북도", "Jeollabuk-do"],
  ["고창군", "Gochang-gun"], ["군산시", "Gunsan-si"], ["김제시", "Gimje-si"], ["남원시", "Namwon-si"],
  ["무주군", "Muju-gun"], ["부안군", "Buan-gun"], ["순창군", "Sunchang-gun"], ["완주군", "Wanju-gun"],
  ["익산시", "Iksan-si"], ["임실군", "Imsil-gun"], ["장수군", "Jangsu-gun"], ["전주시", "Jeonju-si"],
  ["정읍시", "Jeongeup-si"], ["진안군", "Jinan-gun"], ["전라남도", "Jeollanam-do"], ["강진군", "Gangjin-gun"],
  ["고흥군", "Goheung-gun"], ["곡성군", "Gokseong-gun"], ["광양시", "Gwangyang-si"], ["구례군", "Gurye-gun"],
  ["나주시", "Naju-si"], ["담양군", "Damyang-gun"], ["목포시", "Mokpo-si"], ["무안군", "Muan-gun"],
  ["보성군", "Boseong-gun"], ["순천시", "Suncheon-si"], ["신안군", "Sinan-gun"], ["여수시", "Yeosu-si"],
  ["영광군", "Yeonggwang-gun"], ["영암군", "Yeongam-gun"], ["완도군", "Wando-gun"], ["장성군", "Jangseong-gun"],
  ["장흥군", "Jangheung-gun"], ["진도군", "Jindo-gun"], ["함평군", "Hampyeong-gun"], ["해남군", "Haenam-gun"],
  ["화순군", "Hwasun-gun"], ["경상북도", "Gyeongsangbuk-do"], ["경산시", "Gyeongsan-si"], ["경주시", "Gyeongju-si"],
  ["고령군", "Goryeong-gun"], ["구미시", "Gumi-si"], ["군위군", "Gunwi-gun"], ["김천시", "Gimcheon-si"],
  ["문경시", "Mungyeong-si"], ["봉화군", "Bonghwa-gun"], ["상주시", "Sangju-si"], ["성주군", "Seongju-gun"],
  ["안동시", "Andong-si"], ["영덕군", "Yeongdeok-gun"], ["영양군", "Yeongyang-gun"], ["영주시", "Yeongju-si"],
  ["영천시", "Yeongcheon-si"], ["예천군", "Yecheon-gun"], ["울릉군", "Ulleung-gun"], ["울진군", "Uljin-gun"],
  ["의성군", "Uiseong-gun"], ["청도군", "Cheongdo-gun"], ["칠곡군", "Chilgok-gun"], ["포항시", "Pohang-si"],
  ["경상남도", "Gyeongsangnam-do"], ["거제시", "Geoje-si"], ["거창군", "Geochang-gun"], ["김해시", "Gimhae-si"],
  ["남해군", "Namhae-gun"], ["밀양시", "Miryang-si"], ["사천시", "Sacheon-si"], ["산청군", "Sancheong-gun"],
  ["양산시", "Yangsan-si"], ["의령군", "Uiryeong-gun"], ["진주시", "Jinju-si"], ["합천군", "Hapcheon-gun"],
  ["창녕군", "Changnyeong-gun"], ["창원시", "Changwon-si"], ["통영시", "Tongyeong-si"], ["하동군", "Hadong-gun"],
  ["함안군", "Haman-gun"], ["함양군", "Hamyang-gun"], ["제주특별자치도", "Jeju-do"], ["서귀포시", "Seogwipo-si"],
  ["제주시", "Jeju-si"],
]);

/** 거주지 값("일본 +81 / …")의 국가 ISO 코드. 목록에 없는 값이면 undefined. */
export function residenceCountryCode(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return countryCodes.get(value.split(RESIDENCE_SEPARATOR)[0]);
}

export function englishResidenceArea(value: string): string {
  return englishAreas.get(value) ?? value;
}

export function englishResidenceCountries(): Array<{ value: string; label: string }> {
  const names = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
  return RESIDENCE_COUNTRIES.map((value) => {
    const code = countryCodes.get(value);
    const name = code ? names.of(code) : undefined;
    return { value, label: name ? name + value.slice(value.lastIndexOf(" +")) : value };
  }).sort((a, b) => a.label.localeCompare(b.label, "en"));
}

export function residenceIssue(value: unknown): "required" | "not_an_option" | undefined {
  if (typeof value !== "string") return "not_an_option";
  const [country, region, district, ...rest] = value.split(RESIDENCE_SEPARATOR);
  if (!countryCodes.has(country) || rest.length > 0) return "not_an_option";
  if (country !== KOREA_RESIDENCE) return region === undefined ? undefined : "not_an_option";
  if (!region || !district) return "required";
  const legacyDistrict = region === "세종특별자치시" && district === "세롬동" ? "새롬동" : district;
  if (!RESIDENCE_REGIONS.get(region)?.includes(legacyDistrict)) return "not_an_option";
}
