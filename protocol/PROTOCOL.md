=== НАЧАЛО ПРОТОКОЛА, ВЕРСИЯ 1 ===
Этот раздел дословно одинаков в приложении и в облачной задаче. Менять его можно только в обоих местах сразу.

P1. ГДЕ ЧТО ЛЕЖИТ (закрытый репозиторий)
Ветка main, папка protocol/: PROTOCOL.md, ROUTINE.md, validate.mjs, version.json. Пишет только приложение.
Ветка inbox, папка inbox/<submission_id>/: submission.json и фото рядом с ним. Пишет только приложение.
Ветка claude/data пишется только облачной задачей (приложение лишь один раз создаёт саму ветку):
  state/lease.json                               кто сейчас работает
  courses/<course_id>/course.json                программа курса
  courses/<course_id>/lessons/<lesson_id>.json   один урок в одном файле
  results/<submission_id>.json                   ответ на отправку

P2. ОБЩИЕ ПРАВИЛА
- Один файл = один объект JSON в UTF-8. В каждом есть schema_version (число 1) и kind.
- Все поля из примеров обязательны. Нет значения: null, "" или []. Незнакомые поля читатель пропускает без ошибки.
- Время: UTC, вид 2026-12-25T01:46:00Z. Дата без времени: 2026-12-25.
- ID: course_id = c_ и 10 знаков a-z0-9. submission_id = s_, время вида 20261225T014600Z, _ и 6 знаков a-z0-9. lesson_id = l_ и три цифры. item_id = i1, i2... answer_id = a_ и 10 знаков a-z0-9. Задания урока: q1, q2... в quiz и h1, h2... в homework. Новое задание из разбора: f_, последние 6 знаков submission_id, _ и номер.
- Разметка в текстах: **жирный**, *курсив*, `код`, $формула LaTeX$. HTML, картинки и внешние ссылки запрещены.
- JSON создаётся только программой (JSON.stringify или json.dumps), не вручную. В LaTeX каждая обратная косая черта в файле удваивается: "\\frac". Управляющие символы в строках, кроме перевода строки, запрещены: они означают, что формула испорчена.
- Один файл не больше 200 КБ.

P3. КУРС
{"schema_version":1,"kind":"course","id":"c_a1b2c3d4e5","rev":1,"title":"Линейная функция с нуля","subject":"Математика","level":"7 класс, многое забыто","goal":"Уверенно строить и читать графики","deadline":"2027-02-01","language":"ru","buffer_target":7,"status":"active","skills":[{"id":"slope","title":"Угловой коэффициент"},{"id":"intercept","title":"Точка пересечения с осью y"}],"topics":[{"id":"t1","title":"График прямой","summary":"Что значат k и b","skills":["slope","intercept"],"planned_lessons":3}],"author_notes":"Память Claude: что уже объяснено, что даётся трудно","updated_at":"2026-12-25T02:00:00Z"}
status: active, paused, finished. deadline может быть null. buffer_target от 5 до 10. Программа хранится в topics, список готовых уроков определяется по файлам в папке lessons.

P4. УРОК
{"schema_version":1,"kind":"lesson","id":"l_001","course_id":"c_a1b2c3d4e5","topic_id":"t1","order":1,"rev":1,"title":"Что делает число k","goal":"Понимать, как k меняет наклон прямой","minutes":20,"skills":["slope"],"explanation":[{"type":"h","text":"Наклон"},{"type":"p","text":"Число $k$ показывает, на сколько меняется $y$, когда $x$ растёт на 1."},{"type":"list","items":["$k>0$: прямая идёт вверх","$k<0$: прямая идёт вниз"]},{"type":"formula","tex":"k=\\frac{\\Delta y}{\\Delta x}"},{"type":"note","text":"Чем больше $|k|$, тем круче прямая."}],"example":{"prompt":"Прямая проходит через (0; 1) и (2; 5). Найди $k$.","steps":[{"text":"$\\Delta y=5-1=4$, $\\Delta x=2-0=2$","why":"Нужны изменения обеих координат"},{"text":"$k=4/2=2$","why":"Делим изменение $y$ на изменение $x$"}],"answer":"$k=2$"},"scene":{"type":"function_plot","title":"Прямая и её наклон","params":{"curves":[{"expr":"k*x+b","label":"y=kx+b"}],"x":[-5,5],"y":[-5,5],"points":[]},"controls":[{"param":"k","label":"Наклон k","min":-3,"max":3,"step":0.1,"value":1},{"param":"b","label":"Сдвиг b","min":-4,"max":4,"step":0.5,"value":0}],"look_for":"Меняй только k и следи, какая точка остаётся на месте.","fallback_text":"При смене k прямая поворачивается вокруг точки (0; b)."},"mistakes":[{"wrong":"$k=\\Delta x/\\Delta y$","why":"Перепутаны числитель и знаменатель","right":"$k=\\Delta y/\\Delta x$"}],"quiz":[{"id":"q1","kind":"choice","prompt":"Куда идёт прямая при $k=-2$?","skill":"slope","difficulty":1,"hints":["Возьми x=0 и x=1"],"options":["Вверх","Вниз","Горизонтально"],"answer":{"correct":[1]},"solution":"При росте $x$ на 1 значение $y$ падает на 2."}],"homework":[{"id":"h1","kind":"number","prompt":"Прямая проходит через (1; 2) и (3; 8). Найди $k$.","skill":"slope","difficulty":1,"hints":[],"answer":{"value":3,"tolerance":0.001,"unit":""},"solution":"$k=(8-2)/(3-1)=3$"},{"id":"h2","kind":"open","prompt":"Объясни своими словами, почему при $k=0$ прямая горизонтальна.","skill":"slope","difficulty":2,"hints":[],"allow_photo":true,"rubric":["Сказано, что y не меняется при изменении x","Есть пример или формула"],"answer":null,"solution":"При $k=0$ получаем $y=b$: значение не зависит от $x$."}],"summary":["$k$ отвечает за наклон","$k=\\Delta y/\\Delta x$"]}
Блоки explanation: p, h, note (поле text), list (items), formula (tex), code (lang, text), table (head: массив строк, rows: массив массивов строк). scene может быть null, если сцена ничего не проясняет. rev растёт на 1 при каждом исправлении файла.

P5. ВИДЫ ЗАДАНИЙ (поле kind)
choice: options и answer.correct, массив номеров с нуля. Несколько номеров = нужно выбрать все.
number: answer.value, answer.tolerance (допустимая разница), answer.unit (подпись единицы или "").
short: answer.accept, массив допустимых ответов. Сравнение без учёта регистра, лишних пробелов и различия е/ё.
open: allow_photo, rubric, answer равен null. Проверяет Claude.
Поля id, prompt, skill, difficulty (1, 2 или 3), hints, solution есть у всех видов. solution приложение показывает только после ответа.

P6. СЦЕНЫ
Общий вид: type, title, params, controls, look_for, fallback_text, как в примере урока. Ползунок: param, label, min, max, step, value. В сценах с формулами param это имя переменной из формулы, в остальных это путь к числу внутри params, например size.h или layers.0.thickness.
Формула это строка данных, не код. Разрешены числа, + - * / ^ ( ), переменные x y t и имена ползунков, константы pi и e, функции sin cos tan asin acos atan sqrt abs exp ln log10 floor min max. Знак умножения обязателен.
params по типам:
function_plot {"curves":[{"expr":"a*sin(x)","label":"волна"}],"x":[-6,6],"y":[-3,3],"points":[{"x":0,"y":0,"label":"O"}]}
surface       {"expr":"a*(x^2-y^2)","x":[-2,2],"y":[-2,2]}
trajectory    {"x":"v*t","y":"0","z":"h-4.9*t^2","t":[0,2],"trace":true}
solid         {"shape":"cone","size":{"r":1,"h":2},"section":0.5,"edges":true}
vectors       {"vectors":[{"from":[0,0,0],"to":[2,1,0],"label":"a"},{"from":[0,0,0],"to":[0,1,2],"label":"b"}],"show_sum":true}
forces        {"body":"block","incline_deg":30,"forces":[{"label":"mg","value":10,"angle_deg":270},{"label":"N","value":8.7,"angle_deg":120}]}
orbit         {"center":{"label":"Солнце","radius":0.4},"bodies":[{"label":"Земля","a":2,"e":0.02,"period":6,"radius":0.15}]}
wave          {"mode":"transverse","amplitude":0.5,"wavelength":2,"speed":1,"gap":0}
molecule      {"atoms":[{"el":"O","pos":[0,0,0]},{"el":"H","pos":[0.76,0.59,0]},{"el":"H","pos":[-0.76,0.59,0]}],"bonds":[[0,1,1],[0,2,1]]}
lattice       {"cell":"nacl","repeat":2}
layers        {"shape":"sphere","cut":true,"layers":[{"label":"Ядро","thickness":1.2,"color":"#FFD59A","note":"Самая горячая часть"},{"label":"Мантия","thickness":1.5,"color":"#C96F4A","note":""}]}
network       {"layout":"timeline","nodes":[{"id":"n1","label":"Причина","group":1},{"id":"n2","label":"Следствие","group":2}],"edges":[["n1","n2","ведёт к"]]}
bars          {"rows":["2024","2025"],"cols":["План","Факт"],"values":[[10,8],[12,13]],"unit":"тыс."}
circuit       {"parts":[{"id":"V1","kind":"battery","from":[0,0],"to":[0,3],"label":"{V} В"},{"id":"R1","kind":"resistor","from":[0,3],"to":[4,3],"label":"R = {R} Ом"},{"id":"D1","kind":"led","from":[4,3],"to":[4,0],"label":"D1","glow":"(V-2)/R*50"},{"id":"W1","kind":"wire","from":[4,0],"to":[0,0],"label":""}],"flow":{"path":[[0,0],[0,3],[4,3],[4,0],[0,0]],"speed":"(V-2)/R*100"},"readings":[{"label":"Ток","expr":"1000*(V-2)/R","unit":"мА"}]}
Пояснения. solid.shape и size: box a b c, sphere r, cylinder r h, cone r h, pyramid n a h, prism n a h, torus R r. section это высота сечения от 0 до 1 или null. forces: углы в вертикальной плоскости от направления вправо против часовой стрелки, body: block или point. wave.mode: transverse, longitudinal, interference, gap это расстояние между источниками для interference. molecule.bonds: номер атома, номер атома, кратность. lattice.cell: sc, bcc, fcc, nacl, diamond. layers идут изнутри наружу или снизу вверх, shape: sphere, cylinder, stack. network.layout: force, layers, timeline. circuit это электрическая схема на клетчатом листе, формулы в ней работают как в других сценах с формулами. kind детали: wire, resistor, capacitor, inductor, battery (to это плюс), diode, led, lamp, switch (поле closed: true или false), meter, ground, npn, nmos. У деталей с двумя выводами from и to это точки [x, y] с целыми числами. У ground есть только at. У npn и nmos: from это коллектор или сток, to это эмиттер или исток, base это база или затвор. glow у led и lamp необязательно: формула яркости от 0 до 1. flow показывает ток: path это путь по проводам от плюса к минусу и обратно, speed это формула скорости в клетках в секунду. flow может быть null, readings может быть пустым. В подписях деталей и кривых {R} заменяется значением ползунка R.

P7. ОТПРАВКА (submission.json)
{"schema_version":1,"kind":"submission","id":"s_20261225T014600Z_k7f2qa","created_at":"2026-12-25T01:46:00Z","app_version":"1.0.0","retry_of":null,"progress":[{"course_id":"c_a1b2c3d4e5","done_lessons":["l_001"],"weak_skills":[{"skill":"slope","wrong":3,"total":5}]}],"items":[{"item_id":"i1","type":"homework","answers":[{"answer_id":"a_9x8y7z6w5v","course_id":"c_a1b2c3d4e5","lesson_id":"l_001","task_id":"h2","task_snapshot":{"kind":"open","prompt":"Объясни своими словами, почему при $k=0$ прямая горизонтальна.","skill":"slope","rubric":["Сказано, что y не меняется при изменении x","Есть пример или формула"]},"text":"Потому что x равен нулю","photos":["photo-01.jpg"],"answered_at":"2026-12-24T20:10:00Z"}],"local_attempts":[{"course_id":"c_a1b2c3d4e5","lesson_id":"l_001","task_id":"h1","correct":false,"answer":"0.33","answered_at":"2026-12-24T20:05:00Z"}]},{"item_id":"i2","type":"new_course","course_id":"c_f6g7h8i9j0","request":{"subject":"Физика","level":"с нуля","goal":"Понять механику","deadline":null,"language":"ru","buffer_target":7,"wishes":"Больше примеров из жизни"}},{"item_id":"i3","type":"more_lessons","course_id":"c_a1b2c3d4e5","reason":"buffer_low","repair_lessons":[],"wishes":""},{"item_id":"i4","type":"connection_test","echo":"k7f2"}]}
Одна отправка может нести любые из четырёх видов items в любом количестве. reason: buffer_low, student_request, repair (тогда repair_lessons содержит ID испорченных уроков). local_attempts это ответы, уже проверенные на телефоне, повторно их не проверяют. lesson_id равен null, если задание пришло из разбора (task_id начинается с f_). Имена фото уникальны внутри отправки. После создания Issue отправка не меняется никогда.

P8. ISSUE
Заголовок: [study] <submission_id>. Тело: только JSON, без другого текста:
{"schema_version":1,"kind":"issue_pointer","submission_id":"s_20261225T014600Z_k7f2qa","branch":"inbox","path":"inbox/s_20261225T014600Z_k7f2qa/submission.json","files":["submission.json","photo-01.jpg"]}
Issue создаётся последним, когда все файлы из files уже лежат в ветке inbox.

P9. РЕЗУЛЬТАТ (results/<submission_id>.json)
{"schema_version":1,"kind":"result","submission_id":"s_20261225T014600Z_k7f2qa","processed_at":"2026-12-25T02:05:00Z","complete":true,"error":null,"items":[{"item_id":"i1","type":"homework","status":"done","message":"Проверен 1 ответ","reviews":[{"answer_id":"a_9x8y7z6w5v","verdict":"wrong","score":0.2,"what_is_right":"Верно, что дело в нуле.","error_location":"Слова «x равен нулю»","error_reason":"Нулю равен коэффициент k, а x может быть любым.","correct_solution":"При $k=0$ получаем $y=b$, поэтому $y$ одинаков для всех $x$.","skill":"slope","photo_note":"","follow_up":{"id":"f_k7f2qa_1","kind":"number","prompt":"Дана прямая $y=0\\cdot x+4$. Чему равен $y$ при $x=100$?","skill":"slope","difficulty":1,"hints":[],"answer":{"value":4,"tolerance":0,"unit":""},"solution":"$0\\cdot 100+4=4$"}}]},{"item_id":"i2","type":"new_course","status":"done","message":"Программа готова","course_id":"c_f6g7h8i9j0","lessons_added":["l_001","l_002","l_003","l_004","l_005"]},{"item_id":"i3","type":"more_lessons","status":"done","message":"","course_id":"c_a1b2c3d4e5","lessons_added":["l_006"]},{"item_id":"i4","type":"connection_test","status":"done","message":"Связь работает","echo":"k7f2"}]}
verdict: correct, partial, wrong, unreadable. score от 0 до 1, при unreadable равен null. unreadable ставят, когда оценить нечего: фото не читается или ученик написал, что пропускает ответ. follow_up это задание по правилам P5 или null, если ответ полностью верный. status: done или error, при error причина простыми словами в message. Если вся отправка повреждена: items пустой, error равен {"code":"bad_submission","message":"причина"}, complete равен true.
complete: false означает, что готова только часть. Отправка считается обработанной тогда и только тогда, когда есть её файл результата с complete: true. Состояние Issue на это не влияет.

P10. БЛОКИРОВКА (state/lease.json)
{"schema_version":1,"kind":"lease","holder":"случайная строка запуска","started_at":"2026-12-25T02:00:00Z","expires_at":"2026-12-25T02:45:00Z","submission_ids":["s_20261225T014600Z_k7f2qa"]}
Файла нет или expires_at в прошлом: никто не работает.

P11. СТАТУСЫ ОТВЕТА В ПРИЛОЖЕНИИ
сохранено: ответ записан на телефоне, Issue ещё не подтверждён. отправлено: известен номер Issue. проверяется: ID отправки есть в действующем lease.json. проверено: есть результат с complete: true и разбором этого ответа. ошибка: нужна помощь ученика, причина написана простыми словами.
=== КОНЕЦ ПРОТОКОЛА, ВЕРСИЯ 1 ===
