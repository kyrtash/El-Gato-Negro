import { SHOTS, type ShotSpec } from './productionData';
import { estimateNarrationDurationSec } from './narrationTiming';

export type ElGatoNegroEdition = 'integral_v2' | 'classic';

export interface PdfParagraphBlueprint {
  paragraphNumber: number;
  pageNumber: number;
  chapterId: number;
  chapterTitle: string;
  title: string;
  storyBeatRef: string;
  dramaticObjective: string;
  shotSize: ShotSpec['shotSize'];
  cameraMove: ShotSpec['cameraMove'];
  speaker: ShotSpec['speaker'];
  cameraQuadrantShift: [number, number, number];
  fovDelta: number;
  verbatimText: string;
}

const SHOTS_BY_ID = Object.fromEntries(SHOTS.map((s) => [s.id, s])) as Record<string, ShotSpec>;

/**
 * 100% verbatim paragraphs extracted from the attached unabridged Freeditorial PDF
 * (/assets/aistudio/2_El_gato_negro_0febedee.pdf, Pages 2-9). Zero summarization.
 */
export const PDF_PARAGRAPH_BLUEPRINTS: PdfParagraphBlueprint[] = [
  // CAPÍTULO I — La confesión en la celda (Pág. 2)
  {
    paragraphNumber: 1,
    pageNumber: 2,
    chapterId: 1,
    chapterTitle: 'I. La confesión en la celda',
    title: 'La confesión ante la muerte inminente',
    storyBeatRef: 's01',
    dramaticObjective: 'Establecer el tono confesional íntegro desde la celda en vísperas de la ejecución.',
    shotSize: 'PM',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'Ni espero ni quiero que se dé crédito a la historia más extraordinaria, y, sin embargo, más familiar, que voy a referir. Tratándose de un caso en el que mis sentidos se niegan a aceptar su propio testimonio, yo habría de estar realmente loco si así lo creyera. No obstante, no estoy loco, y, con toda seguridad, no sueño. Pero mañana puedo morir y quisiera aliviar hoy mi espíritu.',
  },
  {
    paragraphNumber: 2,
    pageNumber: 2,
    chapterId: 1,
    chapterTitle: 'I. La confesión en la celda',
    title: 'Una serie normal de causas y efectos naturalísimos',
    storyBeatRef: 's02',
    dramaticObjective: 'Contrastar la lucidez analítica del reo frente al horror de los hechos domésticos.',
    shotSize: 'PP',
    cameraMove: 'paneo_lento',
    speaker: 'Narrador',
    cameraQuadrantShift: [0.35, -0.1, -0.25],
    fovDelta: -1.5,
    verbatimText:
      'Mi inmediato deseo es mostrar al mundo, clara, concretamente y sin comentarios, una serie de simples acontecimientos domésticos que, por sus consecuencias, me han aterrorizado, torturado y anonadado. A pesar de todo, no trataré de esclarecerlos. A mí casi no me han producido otro sentimiento que el de horror; pero a muchas personas les parecerán menos terribles que insólitos. Tal vez más tarde haya una inteligencia que reduzca mi fantasma al estado de lugar común. Alguna inteligencia más serena, más lógica y mucho menos excitable que la mía, encontrará tan sólo en las circunstancias que relato con terror una serie normal de causas y de efectos naturalísimos.',
  },

  // CAPÍTULO II — Infancia, esposa y Plutón (Págs. 2-3)
  {
    paragraphNumber: 3,
    pageNumber: 2,
    chapterId: 2,
    chapterTitle: 'II. Infancia, esposa y Plutón',
    title: 'La ternura infantil y el amor desinteresado de los animales',
    storyBeatRef: 's03',
    dramaticObjective: 'Establecer la compasión original del protagonista frente a la mezquindad humana.',
    shotSize: 'PG',
    cameraMove: 'dolly_lateral',
    speaker: 'Narrador',
    cameraQuadrantShift: [0.2, 0.15, 0.3],
    fovDelta: 1.0,
    verbatimText:
      'La docilidad y humanidad de mi carácter sorprendieron desde mi infancia. Tan notable era la ternura de mi corazón, que había hecho de mí el juguete de mis amigos. Sentía una auténtica pasión por los animales, y mis padres me permitieron poseer una gran variedad de favoritos. Casi todo el tiempo lo pasaba con ellos, y nunca me consideraba tan feliz como cuando les daba de comer o los acariciaba. Con los años aumentó esta particularidad de mi carácter, y cuando fui hombre hice de ella una de mis principales fuentes de goce. Aquellos que han profesado afecto a un perro fiel y sagaz no requieren la explicación de la naturaleza o intensidad de los goces que eso puede producir. En el amor desinteresado de un animal, en el sacrificio de sí mismo, hay algo que llega directamente al corazón del que con frecuencia ha tenido ocasión de comprobar la amistad mezquina y la frágil fidelidad del Hombre natural.',
  },
  {
    paragraphNumber: 4,
    pageNumber: 2,
    chapterId: 2,
    chapterTitle: 'II. Infancia, esposa y Plutón',
    title: 'Matrimonio joven y la colección doméstica',
    storyBeatRef: 's03',
    dramaticObjective: 'Mostrar el salón vivo con pájaros, pez de oro, perro, conejos, mono pequeño y gato.',
    shotSize: 'PE',
    cameraMove: 'paneo_lento',
    speaker: 'Narrador',
    cameraQuadrantShift: [-1.1, -0.25, -0.45],
    fovDelta: -1.0,
    verbatimText:
      'Me casé joven. Tuve la suerte de descubrir en mi mujer una disposición semejante a la mía. Habiéndose dado cuenta de mi gusto por estos favoritos domésticos, no perdió ocasión alguna de proporcionármelos de la especie más agradable. Tuvimos pájaros, un pez de color de oro, un magnífico perro, conejos, un mono pequeño y un gato.',
  },
  {
    paragraphNumber: 5,
    pageNumber: 2,
    chapterId: 2,
    chapterTitle: 'II. Infancia, esposa y Plutón',
    title: 'La superstición de las brujas disimuladas',
    storyBeatRef: 's04',
    dramaticObjective: 'Subrayar la sagacidad de Plutón y la advertencia supersticiosa de la esposa.',
    shotSize: 'PM',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [0.45, 0.1, -0.35],
    fovDelta: -1.5,
    verbatimText:
      'Era este último animal muy fuerte y bello, completamente negro y de una sagacidad maravillosa. Mi mujer, que era, en el fondo, algo supersticiosa, hablando de su inteligencia, aludía frecuentemente a la antigua creencia popular que consideraba a todos los gatos negros como brujas disimuladas. No quiere esto decir que hablara siempre en serio sobre este particular, y lo consigno sencillamente porque lo recuerdo.',
  },
  {
    paragraphNumber: 6,
    pageNumber: 2,
    chapterId: 2,
    chapterTitle: 'II. Infancia, esposa y Plutón',
    title: 'Plutón, el predilecto amigo por casa y calles',
    storyBeatRef: 's04',
    dramaticObjective: 'Sellar la devoción mutua entre el narrador y Plutón antes de su caída moral.',
    shotSize: 'PP',
    cameraMove: 'dolly_lateral',
    speaker: 'Narrador',
    cameraQuadrantShift: [1.4, -0.2, 0.25],
    fovDelta: -2.0,
    verbatimText:
      'Plutón —se llamaba así el gato— era mi predilecto amigo. Sólo yo le daba de comer, y adondequiera que fuese me seguía por la casa. Incluso me costaba trabajo impedirle que me fuera siguiendo por las calles.',
  },

  // CAPÍTULO III — El demonio de la intemperancia y la mutilación (Pág. 3)
  {
    paragraphNumber: 7,
    pageNumber: 3,
    chapterId: 3,
    chapterTitle: 'III. El demonio de la intemperancia',
    title: 'Alteración funesta del carácter y violencia en el hogar',
    storyBeatRef: 's05',
    dramaticObjective: 'Retratar el descenso progresivo por la bebida hacia el trato brutal a esposa y favoritos.',
    shotSize: 'PE',
    cameraMove: 'paneo_lento',
    speaker: 'Narrador',
    cameraQuadrantShift: [-0.4, 0.1, 0.2],
    fovDelta: 0.5,
    verbatimText:
      'Nuestra amistad subsistió así algunos años, durante los cuales mi carácter y mi temperamento —me sonroja confesarlo—, por causa del demonio de la intemperancia, sufrió una alteración radicalmente funesta. De día en día me hice más taciturno, más irritable, más indiferente a los sentimientos ajenos. Empleé con mi mujer un lenguaje brutal, y con el tiempo la afligí incluso con violencias personales. Naturalmente, mi pobre favorito debió de notar el cambio de mi carácter. No solamente, no les hacía caso alguno, sino que los maltrataba.',
  },
  {
    paragraphNumber: 8,
    pageNumber: 3,
    chapterId: 3,
    chapterTitle: 'III. El demonio de la intemperancia',
    title: '¿Qué mal admite comparación con el alcohol?',
    storyBeatRef: 's05',
    dramaticObjective: 'Mostrar el maltrato hacia conejos, mono y perro mientras el viejo Plutón comienza a sufrir.',
    shotSize: 'PM',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [-1.3, -0.15, -0.5],
    fovDelta: -1.5,
    verbatimText:
      'Sin embargo, por lo que se refiere a Plutón, aún despertaba en mí la consideración suficiente para no pegarle. En cambio, no sentía ningún escrúpulo en maltratar a los conejos, al mono e incluso al perro, cuando, por casualidad o afecto, se cruzaban en mi camino. Pero iba secuestrándome mi mal, porque, ¿qué mal admite una comparación con el alcohol? Andando el tiempo, el mismo Plutón, que envejecía y, naturalmente, se hacía un poco huraño, comenzó a conocer los efectos de mi perverso carácter.',
  },
  {
    paragraphNumber: 9,
    pageNumber: 3,
    chapterId: 3,
    chapterTitle: 'III. El demonio de la intemperancia',
    title: 'La noche de ginebra, la mordedura y el cortaplumas',
    storyBeatRef: 's06',
    dramaticObjective: 'Ejecutar la atrocidad del ojo vaciado bajo el furor demoníaco de la embriaguez.',
    shotSize: 'PP',
    cameraMove: 'contrapicado',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'Una noche, en ocasión de regresar a casa completamente ebrio, de vuelta de uno de mis frecuentes escondrijos del barrio, me pareció que el gato evitaba mi presencia. Lo cogí, pero él, horrorizado por mi violenta actitud, me hizo en la mano, con los dientes, una leve herida. De mí se apoderó repentinamente un furor demoníaco. En aquel instante dejé de conocerme. Pareció como si, de pronto, mi alma original hubiese abandonado mi cuerpo, y una ruindad superdemoníaca, saturada de ginebra, se filtró en cada una de las fibras de mi ser. Del bolsillo de mi chaleco saqué un cortaplumas, lo abrí, cogí al pobre animal por la garganta y, deliberadamente, le vacié un ojo… Me cubre el rubor, me abrasa, me estremezco al escribir esta abominable atrocidad.',
  },
  {
    paragraphNumber: 10,
    pageNumber: 3,
    chapterId: 3,
    chapterTitle: 'III. El demonio de la intemperancia',
    title: 'El despertar, el remordimiento débil y el vino',
    storyBeatRef: 's06',
    dramaticObjective: 'Capturar el contraste moral al amanecer tras disiparse la crápula nocturna.',
    shotSize: 'PM',
    cameraMove: 'estatico_tenso',
    speaker: 'Narrador',
    cameraQuadrantShift: [0.8, 0.25, 0.65],
    fovDelta: 2.0,
    verbatimText:
      'Cuando, al amanecer, hube recuperado la razón, cuando se hubieron disipado los vapores de mi crápula nocturna, experimenté un sentimiento mitad horror, mitad remordimiento, por el crimen que había cometido. Pero, todo lo más, era un débil y equívoco sentimiento, y el alma no sufrió sus acometidas. Volví a sumirme en los excesos, y no tardé en ahogar en el vino todo el recuerdo de mi acción.',
  },

  // CAPÍTULO IV — El espíritu de perversidad y el ahorcamiento (Págs. 3-4)
  {
    paragraphNumber: 11,
    pageNumber: 3,
    chapterId: 4,
    chapterTitle: 'IV. El espíritu de perversidad',
    title: 'La órbita vacía, la huida y el brote de la irritación',
    storyBeatRef: 's07',
    dramaticObjective: 'Mostrar a Plutón tuerto huyendo aterrado mientras la aflicción muta en irritación.',
    shotSize: 'PE',
    cameraMove: 'dolly_lateral',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'Curó entretanto el gato lentamente. La órbita del ojo perdido presentaba, es cierto, un aspecto espantoso. Pero después, con el tiempo, no pareció que se daba cuenta de ello. Según su costumbre, iba y venía por la casa; pero, como debí suponerlo, en cuanto veía que me aproximaba a él, huía aterrorizado. Me quedaba aún lo bastante de mi antiguo corazón para que me afligiera aquella manifiesta antipatía en una criatura que tanto me había amado anteriormente. Pero este sentimiento no tardó en ser desalojado por la irritación. Como para mi caída final e irrevocable, brotó entonces el espíritu de perversidad, espíritu del que la filosofía no se cuida ni poco ni mucho.',
  },
  {
    paragraphNumber: 12,
    pageNumber: 4,
    chapterId: 4,
    chapterTitle: 'IV. El espíritu de perversidad',
    title: 'La filosofía frente al impulso de violar la Ley',
    storyBeatRef: 's07',
    dramaticObjective: 'Exponer la tesis psicológica de Poe sobre la perversidad como facultad primitiva humana.',
    shotSize: 'PP',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [-0.9, -0.15, -0.55],
    fovDelta: -2.0,
    verbatimText:
      'No obstante, tan seguro como que existe mi alma, creo que la perversidad es uno de los primitivos impulsos del corazón humano, una de esas indivisibles primeras facultades o sentimientos que dirigen el carácter del hombre… ¿Quién no se ha sorprendido numerosas veces cometiendo una acción necia o vil, por la única razón de que sabía que no debía cometerla? ¿No tenemos una constante inclinación, pese a lo excelente de nuestro juicio, a violar lo que es la ley, simplemente porque comprendemos que es la Ley?',
  },
  {
    paragraphNumber: 13,
    pageNumber: 4,
    chapterId: 4,
    chapterTitle: 'IV. El espíritu de perversidad',
    title: 'El suplicio a sangre fría en la rama del jardín',
    storyBeatRef: 's08',
    dramaticObjective: 'Consumación del ahorcamiento bajo el cielo nocturno entre lágrimas y remordimiento mortal.',
    shotSize: 'PG',
    cameraMove: 'picado_dramatico',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'Digo que este espíritu de perversidad hubo de producir mi ruina completa. El vivo e insondable deseo del alma de atormentarse a sí misma, de violentar su propia naturaleza, de hacer el mal por amor al mal, me impulsaba a continuar y últimamente a llevar a efecto el suplicio que había infligido al inofensivo animal. Una mañana, a sangre fría, ceñí un nudo corredizo en torno a su cuello y lo ahorqué de la rama de un árbol. Lo ahorqué con mis ojos llenos de lágrimas, con el corazón desbordante del más amargo remordimiento. Lo ahorqué porque sabía que él me había amado, y porque reconocía que no me había dado motivo alguno para encolerizarme con él. Lo ahorqué porque sabía que al hacerlo cometía un pecado, un pecado mortal que comprometía a mi alma inmortal, hasta el punto de colocarla, si esto fuera posible, lejos incluso de la misericordia infinita del muy terrible y misericordioso Dios.',
  },

  // CAPÍTULO V — El incendio nocturno (Pág. 4)
  {
    paragraphNumber: 14,
    pageNumber: 4,
    chapterId: 5,
    chapterTitle: 'V. El incendio nocturno',
    title: '«¡Fuego!» Huida entre las cortinas ardientes',
    storyBeatRef: 's09',
    dramaticObjective: 'Desplegar el incendio con brasas VFX, vigas en colapso y fuga de los tres habitantes.',
    shotSize: 'PG',
    cameraMove: 'dolly_lateral',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'En la noche siguiente al día en que fue cometida una acción tan cruel, me despertó del sueño el grito de: «¡Fuego!». Ardían las cortinas de mi lecho. La casa era una gran hoguera. No sin grandes dificultades, mi mujer, un criado y yo logramos escapar del incendio. La destrucción fue total. Quedé arruinado y me entregué desde entonces a la desesperación.',
  },

  // CAPÍTULO VI — El bajorrelieve en el tabique y su explicación (Págs. 4-5)
  {
    paragraphNumber: 15,
    pageNumber: 4,
    chapterId: 6,
    chapterTitle: 'VI. El bajorrelieve en el tabique',
    title: 'La única pared en pie y el gigantesco gato con cuerda',
    storyBeatRef: 's10',
    dramaticObjective: 'Revelar el prodigio frente a la muchedumbre congregada entre las ruinas humeantes.',
    shotSize: 'PE',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'No intento establecer relación alguna entre causa y efecto con respecto a la atrocidad y el desastre. Estoy por encima de tal debilidad. Pero me limito a dar cuenta de una cadena de hechos y no quiero omitir el menor eslabón. Visité las ruinas el día siguiente al del incendio. Excepto una, todas las paredes se habían derrumbado. Esta sola excepción la constituía un delgado tabique interior, situado casi en la mitad de la casa, contra el que se apoyaba la cabecera de mi lecho. Allí la fábrica había resistido en gran parte a la acción del fuego, hecho que atribuí a haber sido renovada recientemente. En torno a aquella pared se congregaba la multitud, y numerosas personas examinaban una parte del muro con atención viva y minuciosa. Excitaron mi curiosidad las palabras: «extraño», «singular», y otras expresiones parecidas. Me acerqué y vi, a modo de un bajorrelieve esculpido sobre la blanca superficie, la figura de un gigantesco gato. La imagen estaba copiada con una exactitud realmente maravillosa. Rodeaba el cuello del animal una cuerda.',
  },
  {
    paragraphNumber: 16,
    pageNumber: 5,
    chapterId: 6,
    chapterTitle: 'VI. El bajorrelieve en el tabique',
    title: 'Cal, llamas y amoníaco: la explicación racional',
    storyBeatRef: 's11',
    dramaticObjective: 'Mostrar al narrador racionalizando cómo el cuerpo fue arrojado por la ventana al yeso fresco.',
    shotSize: 'PP',
    cameraMove: 'paneo_lento',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'Apenas hube visto esta aparición —porque yo no podía considerar aquello más que como una aparición—, mi asombro y mi terror fueron extraordinarios. Por fin vino en mi amparo la reflexión. Recordaba que el gato había sido ahorcado en un jardín contiguo a la casa. A los gritos de alarma, el jardín fue invadido inmediatamente por la muchedumbre, y el animal debió de ser descolgado por alguien del árbol y arrojado a mi cuarto por una ventana abierta. Indudablemente se hizo esto con el fin de despertarme. El derrumbamiento de las restantes paredes había comprimido a la víctima de mi crueldad en el yeso recientemente extendido. La cal del muro, en combinación con las llamas y el amoníaco del cadáver, produjo la imagen tal como yo la veía.',
  },
  {
    paragraphNumber: 17,
    pageNumber: 5,
    chapterId: 6,
    chapterTitle: 'VI. El bajorrelieve en el tabique',
    title: 'El fantasma persistente y la búsqueda de un sustituto',
    storyBeatRef: 's11',
    dramaticObjective: 'Transitar del desasosiego obsesivo en las ruinas a los tugurios miserables.',
    shotSize: 'PM',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [1.1, 0.2, -0.45],
    fovDelta: -1.0,
    verbatimText:
      'Aunque prontamente satisfice así a mi razón, ya que no por completo mi conciencia, no dejó, sin embargo, de grabar en mi imaginación una huella profunda el sorprendente caso que acabo de dar cuenta. Durante algunos meses no pude liberarme del fantasma del gato, y en todo este tiempo nació en mi alma una especie de sentimiento que se parecía, aunque no lo era, al remordimiento. Llegué incluso a lamentar la pérdida del animal y a buscar en torno mío, en los miserables tugurios que a la sazón frecuentaba, otro favorito de la misma especie y de facciones parecidas que pudiera sustituirle.',
  },

  // CAPÍTULO VII — El bodegón infame y el segundo gato (Pág. 5)
  {
    paragraphNumber: 18,
    pageNumber: 5,
    chapterId: 7,
    chapterTitle: 'VII. El bodegón infame y el segundo gato',
    title: 'El objeto negro sobre el barril de ginebra o ron',
    storyBeatRef: 's12',
    dramaticObjective: 'Revelar al corpulento gato negro con su ancha mancha blanca indefinida sobre el pecho.',
    shotSize: 'PM',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'Me hallaba sentado una noche, medio aturdido, en un bodegón infame, cuando atrajo repentinamente mi atención un objeto negro que yacía en lo alto de uno de los inmensos barriles de ginebra o ron que componían el mobiliario más importante de la sala. Hacía ya algunos momentos que miraba a lo alto del tonel, y me sorprendió no haber advertido el objeto colocado encima. Me acerqué a él y lo toqué. Era un gato negro, enorme, tan corpulento como Plutón, al que se parecía en todo menos en un pormenor: Plutón no tenía un solo pelo blanco en todo el cuerpo, pero éste tenía una señal ancha y blanca, aunque de forma indefinida, que le cubría casi toda la región del pecho.',
  },
  {
    paragraphNumber: 19,
    pageNumber: 5,
    chapterId: 7,
    chapterTitle: 'VII. El bodegón infame y el segundo gato',
    title: 'El ronroneo ante la caricia y la indiferencia del tabernero',
    storyBeatRef: 's13',
    dramaticObjective: 'Mostrar el trato con el tabernero que desconoce por completo al animal.',
    shotSize: 'PE',
    cameraMove: 'dolly_lateral',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'Apenas puse en él mi mano, se levantó repentinamente, ronroneando con fuerza, se restregó contra mi mano y pareció contento de mi atención. Era, pues, el animal que yo buscaba. Me apresuré a proponer al dueño su adquisición, pero éste no tuvo interés alguno por el animal. Ni le conocía ni le había visto hasta entonces.',
  },
  {
    paragraphNumber: 20,
    pageNumber: 5,
    chapterId: 7,
    chapterTitle: 'VII. El bodegón infame y el segundo gato',
    title: 'El regreso a casa y la inmediata amistad con su mujer',
    storyBeatRef: 's13',
    dramaticObjective: 'Seguir al gato desde la salida del bodegón hasta su entrada familiar en la nueva casa.',
    shotSize: 'PM',
    cameraMove: 'paneo_lento',
    speaker: 'Narrador',
    cameraQuadrantShift: [-1.4, -0.25, 0.5],
    fovDelta: -1.5,
    verbatimText:
      'Continué acariciándole, y cuando me disponía a regresar a mi casa, el animal se mostró dispuesto a seguirme. Se lo permití, e inclinándome de cuando en cuando, caminamos hacia mi casa acariciándole. Cuando llegó a ella se encontró como si fuera la suya, y se convirtió rápidamente en el mejor amigo de mi mujer.',
  },

  // CAPÍTULO VIII — Aversión, ojo perdido y la imagen de la horca (Págs. 5-7)
  {
    paragraphNumber: 21,
    pageNumber: 5,
    chapterId: 8,
    chapterTitle: 'VIII. El ojo perdido y la imagen de la horca',
    title: 'La antipatía que crece hasta convertirse en horror',
    storyBeatRef: 's14',
    dramaticObjective: 'Reflejar el rechazo creciente del narrador mientras la casa empobrecida encierra la tensión.',
    shotSize: 'PE',
    cameraMove: 'paneo_lento',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'Por mi parte, no tardó en formarse en mí una antipatía hacia él. Era, pues, precisamente, lo contrario de lo que yo había esperado. No sé cómo ni por qué sucedió esto, pero su evidente ternura me enojaba y casi me fatigaba. Paulatinamente, estos sentimientos de disgusto y fastidio acrecentaron hasta convertirse en la amargura del odio. Yo evitaba su presencia. Una especie de vergüenza, y el recuerdo de mi primera crueldad, me impidieron que lo maltratara. Durante algunas semanas me abstuve de pegarle o de tratarle con violencia; pero gradual, insensiblemente, llegué a sentir por él un horror indecible, y a eludir en silencio, como si huyera de la peste, su odiosa presencia.',
  },
  {
    paragraphNumber: 22,
    pageNumber: 6,
    chapterId: 8,
    chapterTitle: 'VIII. El ojo perdido y la imagen de la horca',
    title: 'El descubrimiento del ojo perdido a la mañana siguiente',
    storyBeatRef: 's14',
    dramaticObjective: 'Enfocar el detalle macabro del segundo gato igualmente privado de un ojo.',
    shotSize: 'PP',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [1.3, -0.1, -0.8],
    fovDelta: -2.0,
    verbatimText:
      'Sin duda, lo que aumentó mi odio por el animal fue el descubrimiento que hice a la mañana del siguiente día de haberlo llevado a casa. Como Plutón, también él había sido privado de uno de sus ojos. Sin embargo, esta circunstancia contribuyó a hacerle más grato a mi mujer, que, como he dicho ya, poseía grandemente la ternura de sentimientos que fue en otro tiempo mi rasgo característico y el frecuente manantial de mis placeres más sencillos y puros.',
  },
  {
    paragraphNumber: 23,
    pageNumber: 6,
    chapterId: 8,
    chapterTitle: 'VIII. El ojo perdido y la imagen de la horca',
    title: 'Caricias espantosas y garras trepando hasta el pecho',
    storyBeatRef: 's14',
    dramaticObjective: 'Mostrar el acoso afectuoso del gato bajo la silla, entre las piernas y sobre las rodillas.',
    shotSize: 'PM',
    cameraMove: 'dolly_lateral',
    speaker: 'Narrador',
    cameraQuadrantShift: [-0.8, 0.15, 0.35],
    fovDelta: 1.0,
    verbatimText:
      'Sin embargo, el cariño que el gato me demostraba parecía crecer en razón directa de mi odio hacia él. Con una tenacidad imposible de hacer comprender al lector, seguía constantemente mis pasos. En cuanto me sentaba, se acurrucaba bajo mi silla, o saltaba sobre mis rodillas, cubriéndome con sus caricias espantosas. Si me levantaba para andar, se metía entre mis piernas y casi me derribaba, o bien, clavando sus largas y agudas garras en mi ropa, trepaba por ellas hasta mi pecho. En esos instantes, aun cuando hubiera querido matarle de un golpe, me lo impedía en parte el recuerdo de mi primer crimen; pero, sobre todo, me apresuro a confesarlo, el verdadero terror del animal.',
  },
  {
    paragraphNumber: 24,
    pageNumber: 6,
    chapterId: 8,
    chapterTitle: 'VIII. El ojo perdido y la imagen de la horca',
    title: 'La mancha blanca adquiere rigurosa nitidez de contornos',
    storyBeatRef: 's15',
    dramaticObjective: 'Aislar la advertencia de la esposa y la transformación paulatina del pecho blanco.',
    shotSize: 'PP',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [-0.6, 0.25, 0.3],
    fovDelta: -1.0,
    verbatimText:
      'Este terror no era positivamente el de un mal físico, y, no obstante, me sería muy difícil definirlo de otro modo. Casi me avergüenza confesarlo. Aun en esta celda de malhechor, casi me avergüenza confesar que el horror y el pánico que me inspiraba el animal se habían acrecentado a causa de una de las fantasías más perfectas que es posible imaginar. Mi mujer, no pocas veces, había llamado mi atención con respecto al carácter de la mancha blanca de que he hablado y que constituía la única diferencia perceptible entre el animal extraño y aquel que había matado yo. Recordará, sin duda, el lector que esta señal, aunque grande, tuvo primitivamente una forma indefinida. Pero lenta, gradualmente, por fases imperceptibles y que mi razón se esforzó durante largo tiempo en considerar como imaginaria, había concluido adquiriendo una nitidez rigurosa de contornos.',
  },
  {
    paragraphNumber: 25,
    pageNumber: 6,
    chapterId: 8,
    chapterTitle: 'VIII. El ojo perdido y la imagen de la horca',
    title: '¡La imagen de la horca! Lúgubre y terrible máquina',
    storyBeatRef: 's15',
    dramaticObjective: 'Plano detalle implacable sobre el dibujo nítido de la horca en el pecho del gato.',
    shotSize: 'PD',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: -2.0,
    verbatimText:
      'En ese momento era la imagen de un objeto que me hace temblar nombrarlo. Era, sobre todo, lo que me hacía mirarle como a un monstruo de horror y repugnancia, y lo que, si me hubiera atrevido, me hubiese impulsado a librarme de él. Era ahora, digo, la imagen de una cosa abominable y siniestra: la imagen ¡de la horca! ¡Oh lúgubre y terrible máquina, máquina de espanto y crimen, de muerte y agonía!',
  },
  {
    paragraphNumber: 26,
    pageNumber: 7,
    chapterId: 8,
    chapterTitle: 'VIII. El ojo perdido y la imagen de la horca',
    title: 'Aliento tibio y pesadilla posada sobre el corazón',
    storyBeatRef: 's15',
    dramaticObjective: 'Reforzar el delirio nocturno azulado y la opresión insomne del protagonista.',
    shotSize: 'PP',
    cameraMove: 'contrapicado',
    speaker: 'Narrador',
    cameraQuadrantShift: [-1.2, 0.35, 0.6],
    fovDelta: 1.5,
    verbatimText:
      'Yo era entonces, en verdad, un miserable, más allá de la miseria posible de la Humanidad. Una bestia bruta, cuyo hermano fue aniquilado por mí con desprecio; una bestia bruta engendraba en mí, en mí, hombre formado a imagen del Altísimo, tan grande e intolerable infortunio. ¡Ay! Ni de día ni de noche conocía yo la paz del descanso. Ni un solo instante, durante el día, me dejaba el animal. Y de noche, a cada momento, cuando salía de mis sueños lleno de indefinible angustia, era tan sólo para sentir el aliento tibio de la cosa sobre mi rostro, y su enorme peso, encarnación de una pesadilla que yo no podía separar de mí y que parecía eternamente posada en mi corazón.',
  },
  {
    paragraphNumber: 27,
    pageNumber: 7,
    chapterId: 8,
    chapterTitle: 'VIII. El ojo perdido y la imagen de la horca',
    title: 'Mi mujer, paño de lágrimas y paciente víctima',
    storyBeatRef: 's14',
    dramaticObjective: 'Mostrar el contraste entre la ira sombría del narrador y la paciencia silenciosa de su mujer.',
    shotSize: 'PM',
    cameraMove: 'estatico_tenso',
    speaker: 'Narrador',
    cameraQuadrantShift: [0.5, 0.25, -0.35],
    fovDelta: 0,
    verbatimText:
      'Bajo tales tormentos sucumbió lo poco que había de bueno en mí. Infames pensamientos se convirtieron en mis íntimos; los más sombríos, los más infames de todos los pensamientos. La tristeza de mi humor de costumbre se acrecentó hasta hacerme aborrecer a todas las cosas y a la Humanidad entera. Mi mujer, sin embargo, no se quejaba nunca. ¡Ay! Era mi paño de lágrimas de siempre. La más paciente víctima de las repentinas, frecuentes e indomables expansiones de una furia a la que ciegamente me abandoné desde entonces.',
  },

  // CAPÍTULO IX — El sótano, el tropiezo y el hacha (Pág. 7)
  {
    paragraphNumber: 28,
    pageNumber: 7,
    chapterId: 9,
    chapterTitle: 'IX. El sótano y el hacha',
    title: 'El tropiezo en los agudos peldaños de la escalera',
    storyBeatRef: 's16',
    dramaticObjective: 'Descender al sótano húmedo con la esposa y el gato enredándose entre las piernas.',
    shotSize: 'PG',
    cameraMove: 'picado_dramatico',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'Para un quehacer doméstico, me acompañó un día al sótano de un viejo edificio en el que nos obligara a vivir nuestra pobreza. Por los agudos peldaños de la escalera me seguía el gato, y, habiéndome hecho tropezar de cabeza, me exasperó hasta la locura.',
  },
  {
    paragraphNumber: 29,
    pageNumber: 7,
    chapterId: 9,
    chapterTitle: 'IX. El sótano y el hacha',
    title: 'La mano que detiene el hacha y el golpe mortal en el cráneo',
    storyBeatRef: 's17',
    dramaticObjective: 'Ejecutar el alzado del hacha, la interposición de la esposa y su caída fulminante sin un gemido.',
    shotSize: 'PM',
    cameraMove: 'contrapicado',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'Apoderándome de un hacha y olvidando en mi furor el espanto pueril que había detenido hasta entonces mi mano, dirigí un golpe al animal, que hubiera sido mortal si le hubiera alcanzado como quería. Pero la mano de mi mujer detuvo el golpe. Una rabia más que diabólica me produjo esta intervención. Liberé mi brazo del obstáculo que lo detenía y le hundí a ella el hacha en el cráneo. Mi mujer cayó muerta instantáneamente, sin exhalar siquiera un gemido.',
  },

  // CAPÍTULO X — El emparedamiento tras la falsa chimenea (Págs. 7-8)
  {
    paragraphNumber: 30,
    pageNumber: 7,
    chapterId: 10,
    chapterTitle: 'X. El emparedamiento en el sótano',
    title: 'Los cinco planes descartados y la decisión medieval',
    storyBeatRef: 's18',
    dramaticObjective: 'Recorrer la mente fría del homicida contemplando el sótano antes de abrir la falsa chimenea.',
    shotSize: 'PE',
    cameraMove: 'dolly_lateral',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'Realizado el horrible asesinato, inmediata y resueltamente procuré esconder el cuerpo. Me di cuenta de que no podía hacerlo desaparecer de la casa, ni de día ni de noche, sin correr el riesgo de que se enteraran los vecinos. Asaltaron mi mente varios proyectos. Pensé por un instante en fragmentar el cadáver y arrojar al suelo los pedazos. Resolví después cavar una fosa en el piso de la cueva. Luego pensé arrojarlo al pozo del jardín. Cambié la idea y decidí embalarlo en un cajón, como una mercancía, en la forma de costumbre, y encargar a un mandadero que se lo llevase de casa. Pero, por último, me detuve ante un proyecto que consideré el más factible. Me decidí a emparedarlo en el sótano, como se dice que hacían en la Edad Media los monjes con sus víctimas.',
  },
  {
    paragraphNumber: 31,
    pageNumber: 7,
    chapterId: 10,
    chapterTitle: 'X. El emparedamiento en el sótano',
    title: 'La humedad del yeso y el saliente de la chimenea artificial',
    storyBeatRef: 's18',
    dramaticObjective: 'Examinar el saliente del muro tapado con ladrillos desmontables.',
    shotSize: 'PM',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [-1.4, -0.25, 0.3],
    fovDelta: -1.5,
    verbatimText:
      'La cueva parecía estar construida a propósito para semejante proyecto. Los muros no estaban levantados con el cuidado de costumbre, y no hacía mucho tiempo habían sido cubiertos en toda su extensión por una capa de yeso que no dejó endurecer la humedad. Por otra parte, había un saliente en uno de los muros, producido por una chimenea artificial o especie de hogar que quedó luego tapado y dispuesto de la misma forma que el resto del sótano. No dudé que me sería fácil quitar los ladrillos de aquel sitio, colocar el cadáver y emparedarlo del mismo modo, de forma que ninguna mirada pudiese descubrir nada sospechoso.',
  },
  {
    paragraphNumber: 32,
    pageNumber: 8,
    chapterId: 10,
    chapterTitle: 'X. El emparedamiento en el sótano',
    title: 'La palanca, la argamasa de cal y el sellado indistinguible',
    storyBeatRef: 's19',
    dramaticObjective: 'Mostrar el uso de la palanca y la paleta cubriendo por completo el nuevo tabique.',
    shotSize: 'PM',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'No me engañó mi cálculo. Ayudado por una palanca, separé sin dificultad los ladrillos, y, habiendo luego aplicado cuidadosamente el cuerpo contra la pared interior, lo sostuve en esta postura hasta poder restablecer sin gran esfuerzo toda la fábrica a su estado primitivo. Con todas las precauciones imaginables, me procuré una argamasa de cal y arena, preparé una capa que no podía distinguirse de la primitiva y cubrí escrupulosamente con ella el nuevo tabique.',
  },
  {
    paragraphNumber: 33,
    pageNumber: 8,
    chapterId: 10,
    chapterTitle: 'X. El emparedamiento en el sótano',
    title: '«Por lo menos, aquí, mi trabajo no ha sido infructuoso»',
    storyBeatRef: 's19',
    dramaticObjective: 'Recoger escombros, barrer el suelo y observar triunfante la pared limpia.',
    shotSize: 'PE',
    cameraMove: 'paneo_lento',
    speaker: 'Narrador',
    cameraQuadrantShift: [1.1, 0.25, 0.7],
    fovDelta: 1.5,
    verbatimText:
      'Cuando terminé, vi que todo había resultado perfecto. La pared no presentaba la más leve señal de arreglo. Con el mayor cuidado barrí el suelo y recogí los escombros, miré triunfalmente en torno mío y me dije: «Por lo menos, aquí, mi trabajo no ha sido infructuoso».',
  },
  {
    paragraphNumber: 34,
    pageNumber: 8,
    chapterId: 10,
    chapterTitle: 'X. El emparedamiento en el sótano',
    title: 'La ausencia del gato y el primer sueño tranquilo',
    storyBeatRef: 's19',
    dramaticObjective: 'Subrayar el alivio engañoso durante la primera noche tras el asesinato.',
    shotSize: 'PP',
    cameraMove: 'estatico_tenso',
    speaker: 'Narrador',
    cameraQuadrantShift: [-0.9, -0.1, 0.9],
    fovDelta: -1.5,
    verbatimText:
      'Mi primera idea, entonces, fue buscar al animal que había sido el causante de tan tremenda desgracia, porque, al fin, había resuelto matarlo. Si en aquel momento hubiera podido encontrarle, nada hubiese evitado su destino. Pero parecía que el artificioso animal, ante la violencia de mi cólera, habíase alarmado y procuraba no presentarse ante mí, desafiando mi mal humor. Imposible describir o imaginar la intensa, la apacible sensación de alivio que trajo a mi corazón la ausencia de la detestable criatura. En toda la noche no se presentó, y ésta fue la primera que gocé desde su entrada en la casa, durmiendo tranquila y profundamente. Sí; dormí con el peso de aquel asesinato en mi alma.',
  },
  {
    paragraphNumber: 35,
    pageNumber: 8,
    chapterId: 10,
    chapterTitle: 'X. El emparedamiento en el sótano',
    title: 'Segundo y tercer día: el sumario sin pistas',
    storyBeatRef: 's19',
    dramaticObjective: 'Cerrar el tercer día con la falsa certeza de una felicidad futura asegurada.',
    shotSize: 'PM',
    cameraMove: 'dolly_lateral',
    speaker: 'Narrador',
    cameraQuadrantShift: [0.45, 0.3, 1.1],
    fovDelta: 1.0,
    verbatimText:
      'Transcurrieron el segundo y el tercer día. Mi verdugo no vino, sin embargo. Como un hombre libre, respiré una vez más. En su terror, el monstruo había abandonado para siempre aquellos lugares. Ya no volvería a verle nunca. Mi dicha era infinita. Me inquietaba muy poco la criminalidad de mi tenebrosa acción. Se incoó una especie de sumario que apuró poco las averiguaciones. También se dispuso un reconocimiento, pero, naturalmente, nada podía descubrirse. Yo daba por asegurada mi felicidad futura.',
  },

  // CAPÍTULO XI — El registro policial del cuarto día y la bravata (Págs. 8-9)
  {
    paragraphNumber: 36,
    pageNumber: 8,
    chapterId: 11,
    chapterTitle: 'XI. El registro policial y la bravata',
    title: 'Al cuarto día: llegada inopinada de los agentes',
    storyBeatRef: 's20',
    dramaticObjective: 'Presentar la entrada policial en el sótano sin turbar la serenidad del homicida.',
    shotSize: 'PG',
    cameraMove: 'paneo_lento',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'Al cuarto día después de haberse cometido el asesinato, se presentó inopinadamente en mi casa un grupo de agentes de policía y procedió de nuevo a una rigurosa investigación del local. Sin embargo, confiado en lo impenetrable del escondite, no experimenté ninguna turbación.',
  },
  {
    paragraphNumber: 37,
    pageNumber: 9,
    chapterId: 11,
    chapterTitle: 'XI. El registro policial y la bravata',
    title: 'Brazos cruzados y júbilo imposible de reprimir',
    storyBeatRef: 's20',
    dramaticObjective: 'Mostrar al narrador paseando indiferente de punta a punta mientras la policía da por concluido el registro.',
    shotSize: 'PE',
    cameraMove: 'dolly_lateral',
    speaker: 'Narrador',
    cameraQuadrantShift: [1.4, -0.3, -0.45],
    fovDelta: -1.5,
    verbatimText:
      'Los agentes quisieron que les acompañase en sus pesquisas. Fue explorado hasta el último rincón. Por tercera o cuarta vez bajaron por último a la cueva. No me alteré lo más mínimo. Como el de un hombre que reposa en la inocencia, mi corazón latía pacíficamente. Recorrí el sótano de punta a punta, crucé los brazos sobre el pecho y me paseé indiferente de un lado a otro. Plenamente satisfecha, la policía se disponía a abandonar la casa. Era demasiado intenso el júbilo de mi corazón para que pudiera reprimirlo. Sentía la viva necesidad de decir una palabra, una palabra tan sólo, a modo de triunfo, y hacer doblemente evidente su convicción con respecto a mi inocencia.',
  },
  {
    paragraphNumber: 38,
    pageNumber: 9,
    chapterId: 11,
    chapterTitle: 'XI. El registro policial y la bravata',
    title: '«Estos muros están construidos con una gran solidez»',
    storyBeatRef: 's21',
    dramaticObjective: 'Escenificar la fanfarronada verbal frente a los agentes que suben la escalera.',
    shotSize: 'PM',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [-0.6, 0.15, 0.45],
    fovDelta: 1.0,
    verbatimText:
      '—Señores —dije, por último, cuando los agentes subían la escalera—, es para mí una gran satisfacción haber desvanecido sus sospechas. Deseo a todos ustedes una buena salud y un poco más de cortesía. Dicho sea de paso, señores, tienen ustedes aquí una casa muy bien construida —apenas sabía lo que hablaba, en mi furioso deseo de decir algo con aire deliberado—. Puedo asegurar que ésta es una casa excelentemente construida. Estos muros… ¿Se van ustedes, señores? Estos muros están construidos con una gran solidez.',
  },
  {
    paragraphNumber: 39,
    pageNumber: 9,
    chapterId: 11,
    chapterTitle: 'XI. El registro policial y la bravata',
    title: 'El golpe frenético del bastón sobre el tabique de la tumba',
    storyBeatRef: 's21',
    dramaticObjective: 'Centrar el impacto exacto del bastón sobre el ladrillo que sella el cadáver.',
    shotSize: 'PP',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: -1.5,
    verbatimText:
      'Entonces, por una fanfarronada frenética, golpeé con fuerza, con un bastón que tenía en la mano en ese momento, precisamente sobre la pared del tabique tras el cual yacía la esposa de mi corazón.',
  },

  // CAPÍTULO XII — El alarido desde la tumba y la revelación final (Pág. 9)
  {
    paragraphNumber: 40,
    pageNumber: 9,
    chapterId: 12,
    chapterTitle: 'XII. El alarido desde la tumba',
    title: 'De sollozo infantil a horrible alarido desde el infierno',
    storyBeatRef: 's22',
    dramaticObjective: 'Capturar la respuesta inhumana desde dentro del muro y el terror paralizante.',
    shotSize: 'PP',
    cameraMove: 'contrapicado',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      '¡Ah! Que por lo menos Dios me proteja y me libre de las garras del archidemonio. Apenas se hubo hundido en el silencio el eco de mis golpes, me respondió una voz desde el fondo de la tumba. Era primero una queja, velada y entrecortada como el sollozo de un niño. Después, enseguida, se hinchó en un grito prolongado, sonoro y continuo, completamente anormal e inhumano. Un alarido, un aullido mitad horror, mitad triunfo, como solamente puede brotar del infierno, horrible armonía que surgiera al unísono de las gargantas de los condenados en sus torturas y de los demonios que gozaban en la condenación.',
  },
  {
    paragraphNumber: 41,
    pageNumber: 9,
    chapterId: 12,
    chapterTitle: 'XII. El alarido desde la tumba',
    title: 'Doce brazos derriban la pared; el cadáver rígido y sangriento',
    storyBeatRef: 's23',
    dramaticObjective: 'Mostrar el desplome físico de la pared, polvo contenido y la aparición del cadáver erguido.',
    shotSize: 'PE',
    cameraMove: 'dolly_lateral',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'Sería una locura expresaros mis pensamientos. Me sentí desfallecer y, tambaleándome, caí contra la pared opuesta. Durante un instante se detuvieron en los escalones los agentes. El terror los había dejado atónitos. Un momento después, doce brazos robustos atacaron la pared, que cayó a tierra de un golpe. El cadáver, muy desfigurado ya y cubierto de sangre coagulada, apareció, rígido, a los ojos de los circunstantes.',
  },
  {
    paragraphNumber: 42,
    pageNumber: 9,
    chapterId: 12,
    chapterTitle: 'XII. El alarido desde la tumba',
    title: '«Yo había emparedado al monstruo en la tumba»',
    storyBeatRef: 's24',
    dramaticObjective: 'Sellar la obra íntegra con el plano detalle del ojo de fuego y fauces rojas sobre la cabeza.',
    shotSize: 'PD',
    cameraMove: 'travelling_in',
    speaker: 'Narrador',
    cameraQuadrantShift: [0, 0, 0],
    fovDelta: 0,
    verbatimText:
      'Sobre su cabeza, con las rojas fauces dilatadas y llameando el único ojo, se posaba el odioso animal cuya astucia me llevó al asesinato y cuya reveladora voz me entregaba al verdugo. Yo había emparedado al monstruo en la tumba.',
  },
];

function countWords(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

function shiftPos(base: [number, number, number], delta: [number, number, number]): [number, number, number] {
  return [
    Number((base[0] + delta[0]).toFixed(3)),
    Number(Math.max(0.45, base[1] + delta[1]).toFixed(3)),
    Number((base[2] + delta[2]).toFixed(3)),
  ];
}

function buildPdfIntegralShots(): ShotSpec[] {
  let cursorT = 0;
  return PDF_PARAGRAPH_BLUEPRINTS.map((bp, idx) => {
    const template = SHOTS_BY_ID[bp.storyBeatRef] ?? SHOTS[0];
    const id = `n${String(idx + 1).padStart(2, '0')}`;
    const duration = estimateNarrationDurationSec(
      {
        id,
        storyBeatRef: bp.storyBeatRef,
        speaker: bp.speaker,
        spokenText: bp.verbatimText,
      },
      { minShotSec: 8.5, leadInSec: 0.25, tailBufferSec: 1.8 }
    );
    const tStart = Number(cursorT.toFixed(2));
    const tEnd = Number((cursorT + duration).toFixed(2));
    cursorT = tEnd;

    const prevBp = idx > 0 ? PDF_PARAGRAPH_BLUEPRINTS[idx - 1] : null;
    const sameSceneContinuation =
      Boolean(prevBp) &&
      prevBp!.storyBeatRef === bp.storyBeatRef &&
      prevBp!.chapterId === bp.chapterId;

    return {
      ...template,
      id,
      storyBeatRef: bp.storyBeatRef,
      shotNumber: idx + 1,
      chapterId: bp.chapterId,
      chapterTitle: bp.chapterTitle,
      title: bp.title,
      tStart,
      tEnd,
      lineRange: [bp.paragraphNumber, bp.paragraphNumber],
      sourceExcerpt: `Pág. ${bp.pageNumber} · «${bp.verbatimText.slice(0, 140)}…»`,
      speaker: bp.speaker,
      spokenText: bp.verbatimText,
      dramaticObjective: bp.dramaticObjective,
      shotSize: bp.shotSize,
      cameraMove: bp.cameraMove,
      transitionIn: sameSceneContinuation ? 'encadenado' : template.transitionIn,
      cameraPos: shiftPos(template.cameraPos, bp.cameraQuadrantShift),
      cameraEndPos: shiftPos(template.cameraEndPos, [
        bp.cameraQuadrantShift[0] * 0.75,
        bp.cameraQuadrantShift[1] * 0.6,
        bp.cameraQuadrantShift[2] * 0.75,
      ]),
      fovStart: (template.fovStart ?? 24) + bp.fovDelta,
      fovEnd: (template.fovEnd ?? template.fovStart ?? 22) + bp.fovDelta,
      fidelityLevel: 1,
    };
  });
}

export const INTEGRAL_PDF_SHOTS: ShotSpec[] = buildPdfIntegralShots();
export const INTEGRAL_PDF_TOTAL_DURATION: number =
  INTEGRAL_PDF_SHOTS[INTEGRAL_PDF_SHOTS.length - 1]?.tEnd ?? 305.0;

export const INTEGRAL_PDF_WORD_COUNT: number = PDF_PARAGRAPH_BLUEPRINTS.reduce(
  (acc, p) => acc + countWords(p.verbatimText),
  0
);

export function verifyPdfEditionCoverage(shots: ShotSpec[] = INTEGRAL_PDF_SHOTS): {
  totalLines: number;
  coveredLines: number;
  missingLines: number[];
  coveragePercent: number;
  chapterCount: number;
  totalWords: number;
} {
  const covered = new Set<number>();
  const chapters = new Set<number>();
  for (const s of shots) {
    chapters.add(s.chapterId);
    for (let ln = s.lineRange[0]; ln <= s.lineRange[1]; ln++) {
      covered.add(ln);
    }
  }
  const missingLines: number[] = [];
  for (let p = 1; p <= PDF_PARAGRAPH_BLUEPRINTS.length; p++) {
    if (!covered.has(p)) missingLines.push(p);
  }
  const totalLines = PDF_PARAGRAPH_BLUEPRINTS.length;
  return {
    totalLines,
    coveredLines: totalLines - missingLines.length,
    missingLines,
    coveragePercent: Math.round(((totalLines - missingLines.length) / totalLines) * 1000) / 10,
    chapterCount: chapters.size,
    totalWords: INTEGRAL_PDF_WORD_COUNT,
  };
}
