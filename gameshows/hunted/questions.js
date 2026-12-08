// Questions for ACE Hunted. The game server reads this file (restart the games server after editing).
// ACE Hunted also uses ACE Crown Quest's questions (crown/questions.js), with two of their wrong answers.
//
// One question per line:   Question? | Right answer | Wrong answer | Wrong answer
// Exactly three options: the right answer first, then two wrong ones. The game shuffles them.
// Lines starting with # are ignored. Don't use the | or ` characters inside a question.
window.HUNTED_PACKS = {
  general: { name: "General knowledge", questions: `
    How many minutes are there in a day? | 1,440 | 1,240 | 1,640
    How many days are there in a leap year? | 366 | 365 | 364
    How many sides does a pentagon have? | 5 | 6 | 8
    How many sides does an octagon have? | 8 | 6 | 10
    How many legs does a spider have? | 8 | 6 | 10
    How many legs does an insect have? | 6 | 8 | 4
    How many hearts does an octopus have? | 3 | 1 | 2
    How many players are on a football (soccer) team on the pitch? | 11 | 10 | 12
    How many strings does a standard violin have? | 4 | 5 | 6
    How many strings does a standard guitar have? | 6 | 5 | 7
    How many keys are on a standard piano? | 88 | 76 | 92
    How many years are in a century? | 100 | 1,000 | 10
    How many years are in a millennium? | 1,000 | 100 | 10,000
    How many years are celebrated by a golden wedding anniversary? | 50 | 25 | 40
    How many years are celebrated by a silver wedding anniversary? | 25 | 10 | 50
    How many years are celebrated by a diamond wedding anniversary? | 60 | 50 | 75
    What is the highest number on a standard dartboard? | 20 | 25 | 50
    How many squares are on a chessboard? | 64 | 81 | 49
    How many pieces does each player start with in chess? | 16 | 12 | 18
    How many dots are on a standard six-sided die in total? | 21 | 18 | 24
    How many cards are in a standard deck, without jokers? | 52 | 54 | 48
    How many zeros are in one million? | 6 | 7 | 5
    What is a baby kangaroo called? | Joey | Kit | Cub
    What is a baby swan called? | Cygnet | Gosling | Duckling
    What is a baby goat called? | Kid | Lamb | Calf
    What is a young horse called? | Foal | Fawn | Cub
    What is a baby owl called? | Owlet | Chick | Fledge
    What is a group of lions called? | Pride | Pack | Herd
    What is a group of crows called? | Murder | Flock | Parliament
    What is a group of owls called? | Parliament | Murder | Gaggle
    What is a group of wolves called? | Pack | Pride | Troop
    What is a male duck called? | Drake | Gander | Cob
    What is a female fox called? | Vixen | Doe | Jill
    What is a male deer called? | Stag | Buck | Bull
    What colour do you get by mixing blue and yellow? | Green | Purple | Orange
    What colour do you get by mixing red and white? | Pink | Orange | Purple
    What colour do you get by mixing red and blue? | Purple | Green | Brown
    What colour is the black box flight recorder on a plane actually painted? | Orange | Black | Red
    Which day of the week is named after the Norse god Thor? | Thursday | Tuesday | Friday
    Which month has the fewest days? | February | April | November
    Which is the first month of the year with exactly 30 days? | April | June | September
    In which month is Halloween? | October | November | September
    On what date is Christmas Day? | 25 December | 24 December | 26 December
    Which month is named after Julius Caesar? | July | June | August
    What is the name for the shape with three sides? | Triangle | Square | Pentagon
    What do you call a word that reads the same backwards and forwards? | Palindrome | Anagram | Acronym
    What do you call a word made by rearranging the letters of another word? | Anagram | Palindrome | Homophone
    What is the opposite of nocturnal? | Diurnal | Lunar | Nightly
    What do bees make? | Honey | Silk | Wax paper
    Which animal is known as the ship of the desert? | Camel | Horse | Lizard
    What is the fastest land animal? | Cheetah | Lion | Pronghorn
    What is the largest animal ever known to have lived? | Blue whale | Megalodon | Argentinosaurus
    What is the tallest animal in the world? | Giraffe | Elephant | Ostrich
    Which bird is a symbol of peace? | Dove | Swan | Robin
    Which bird can fly backwards? | Hummingbird | Swift | Kingfisher
    What is the only mammal that can truly fly? | Bat | Flying squirrel | Sugar glider
    Which animal has black and white stripes and lives in Africa? | Zebra | Okapi | Tapir
    What is a panda's main food? | Bamboo | Eucalyptus | Fish
    What do koalas mainly eat? | Eucalyptus leaves | Bamboo | Insects
    What is a female sheep called? | Ewe | Sow | Mare
    What is a female pig called? | Sow | Ewe | Nanny
    In the nursery rhyme, who sat on a wall? | Humpty Dumpty | Little Jack Horner | Old King Cole
    In the nursery rhyme, what did Jack and Jill go up the hill to fetch? | A pail of water | Some bread | A sheep
    What does a thermometer measure? | Temperature | Pressure | Humidity
    What does a barometer measure? | Air pressure | Temperature | Wind speed
    What does an anemometer measure? | Wind speed | Rainfall | Earthquakes
    What does a seismograph record? | Earthquakes | Rainfall | Sunlight
    Which shape is the base of a pyramid in Egypt? | Square | Triangle | Circle
    How many sides does a 50p coin have? | 7 | 6 | 8
    What is the name of the fairy in Peter Pan? | Tinker Bell | Tiger Lily | Wendy
    What colour are the stars on the flag of the European Union? | Gold | White | Silver
    What colour is a giraffe's tongue? | Dark blue or purple | Pink | Bright red
    What is the main ingredient of guacamole? | Avocado | Pea | Cucumber
    What is a Granny Smith? | An apple | A pear | A plum
    What is the hardest natural substance? | Diamond | Quartz | Titanium
    What is the only letter that doesn't appear in any US state name? | Q | J | X
    Which country gifted the Statue of Liberty to the USA? | France | Britain | Spain
    What colour is a London taxi traditionally? | Black | Yellow | Green
    How many hours ahead of London is Paris (most of the year)? | 1 | 2 | 0
    How many teeth does an adult human usually have? | 32 | 28 | 36
    What is the largest organ of the human body? | Skin | Liver | Brain
    How many bones are in the adult human body? | 206 | 186 | 226
    What is the smallest bone in the human body? | Stapes | Incus | Coccyx
    Which blood type is known as the universal donor? | O negative | AB positive | A negative
    How many chambers does the human heart have? | 4 | 2 | 3
    What is the name of the coloured part of the eye? | Iris | Pupil | Retina
    Which vitamin does your skin make in sunlight? | Vitamin D | Vitamin C | Vitamin A
    What is the medical name for the kneecap? | Patella | Femur | Tibia
    What is the longest bone in the human body? | Femur | Tibia | Humerus
    How many lungs does a person have? | 2 | 1 | 3
    In a game of noughts and crosses, how many squares are there? | 9 | 12 | 16
    What is the name of the paper-folding art from Japan? | Origami | Ikebana | Bonsai
    What is the Japanese art of growing miniature trees? | Bonsai | Origami | Ikebana
    Which item of clothing is a Stetson? | Hat | Boot | Coat
    Which item of clothing is a brogue? | Shoe | Hat | Scarf
    What type of creature is a Komodo dragon? | Lizard | Snake | Crocodile
    What type of animal is a Shetland? | Pony | Sheepdog | Goat
    What type of animal is a dachshund? | Dog | Cat | Rabbit
    What type of animal is a Siamese? | Cat | Dog | Fish
    What type of animal is an Aberdeen Angus? | Cow | Sheep | Pig
    What type of animal is a Clydesdale? | Horse | Dog | Cow
    Which number is the Roman numeral L? | 50 | 100 | 500
    Which number is the Roman numeral C? | 100 | 50 | 1,000
    Which number is the Roman numeral D? | 500 | 50 | 1,000
    Which number is the Roman numeral M? | 1,000 | 500 | 100
    What is the Roman numeral for 9? | IX | XI | VIIII
    What is 12 times 12? | 144 | 124 | 156
    What is the square root of 81? | 9 | 8 | 7
    What is 15 percent of 200? | 30 | 15 | 25
    What is 7 times 8? | 56 | 54 | 64
    What is the next prime number after 7? | 11 | 9 | 13
    How many degrees are in a right angle? | 90 | 180 | 45
    How many degrees are in a full circle? | 360 | 180 | 400
    How many degrees do the angles in a triangle add up to? | 180 | 360 | 90
    How many centimetres are in a metre? | 100 | 1,000 | 10
    How many grams are in a kilogram? | 1,000 | 100 | 10,000
    How many pints are in a gallon (UK)? | 8 | 4 | 10
    How many ounces are in a pound? | 16 | 12 | 14
    How many pounds are in a stone? | 14 | 12 | 16
    How many feet are in a yard? | 3 | 2 | 4
    How many inches are in a foot? | 12 | 10 | 16
    About how many kilometres are in a mile? | 1.6 | 1.2 | 2.1
    How many sides does a dodecagon have? | 12 | 10 | 20
    What is a quarter of 100? | 25 | 20 | 40
    What is a baker's dozen? | 13 | 12 | 14
    How many items are in a gross? | 144 | 100 | 120
    How many years are in a decade? | 10 | 5 | 12
    How many weeks are in a year? | 52 | 48 | 56
    How many seconds are in an hour? | 3,600 | 6,000 | 1,600
  ` },
  world: { name: "The world", questions: `
    What is the capital of Portugal? | Lisbon | Porto | Madrid
    What is the capital of Greece? | Athens | Thessaloniki | Sparta
    What is the capital of the Netherlands? | Amsterdam | Rotterdam | Utrecht
    What is the capital of Belgium? | Brussels | Antwerp | Bruges
    What is the capital of Switzerland? | Bern | Zurich | Geneva
    What is the capital of Austria? | Vienna | Salzburg | Innsbruck
    What is the capital of Poland? | Warsaw | Kraków | Gdańsk
    What is the capital of Hungary? | Budapest | Bucharest | Debrecen
    What is the capital of the Czech Republic? | Prague | Brno | Bratislava
    What is the capital of Romania? | Bucharest | Budapest | Sofia
    What is the capital of Bulgaria? | Sofia | Bucharest | Varna
    What is the capital of Croatia? | Zagreb | Split | Belgrade
    What is the capital of Iceland? | Reykjavík | Oslo | Nuuk
    What is the capital of Russia? | Moscow | St Petersburg | Kyiv
    What is the capital of Ukraine? | Kyiv | Lviv | Odesa
    What is the capital of India? | New Delhi | Mumbai | Kolkata
    What is the capital of China? | Beijing | Shanghai | Hong Kong
    What is the capital of Thailand? | Bangkok | Phuket | Hanoi
    What is the capital of Vietnam? | Hanoi | Ho Chi Minh City | Bangkok
    What is the capital of Indonesia? | Jakarta | Bali | Surabaya
    What is the capital of the Philippines? | Manila | Cebu | Davao
    What is the capital of Pakistan? | Islamabad | Karachi | Lahore
    What is the capital of Saudi Arabia? | Riyadh | Jeddah | Mecca
    What is the capital of Iran? | Tehran | Baghdad | Isfahan
    What is the capital of Jordan? | Amman | Damascus | Beirut
    What is the capital of Kenya? | Nairobi | Mombasa | Kampala
    What is the capital of Nigeria? | Abuja | Lagos | Accra
    What is the capital of Ghana? | Accra | Lagos | Kumasi
    What is the capital of Morocco? | Rabat | Casablanca | Marrakesh
    What is the capital of Ethiopia? | Addis Ababa | Nairobi | Asmara
    What is the capital of Mexico? | Mexico City | Guadalajara | Cancún
    What is the capital of Cuba? | Havana | Santiago de Cuba | Kingston
    What is the capital of Jamaica? | Kingston | Montego Bay | Havana
    What is the capital of Venezuela? | Caracas | Maracaibo | Bogotá
    What is the capital of Uruguay? | Montevideo | Buenos Aires | Asunción
    What is the capital of the USA? | Washington, D.C. | New York | Philadelphia
    What is the largest country in the world by area? | Russia | Canada | China
    What is the smallest country in the world? | Vatican City | Monaco | San Marino
    What is the longest river in the world? | Nile | Amazon | Yangtze
    What is the longest river in the UK? | Severn | Thames | Trent
    Which river flows through London? | Thames | Severn | Mersey
    Which river flows through Paris? | Seine | Loire | Rhône
    Which river flows through Rome? | Tiber | Arno | Po
    Which river flows through Cairo? | Nile | Euphrates | Congo
    What is the highest mountain in the world? | Mount Everest | K2 | Kangchenjunga
    What is the highest mountain in Africa? | Kilimanjaro | Mount Kenya | Mount Elgon
    What is the highest mountain in the UK? | Ben Nevis | Snowdon | Scafell Pike
    What is the highest mountain in Wales? | Snowdon | Ben Nevis | Cader Idris
    What is the highest mountain in England? | Scafell Pike | Helvellyn | Snowdon
    What is the largest desert in the world, if you count cold deserts? | Antarctica | Sahara | Gobi
    What is the largest hot desert in the world? | Sahara | Kalahari | Gobi
    What is the largest ocean? | Pacific | Atlantic | Indian
    What is the largest continent? | Asia | Africa | North America
    Which continent is Egypt in? | Africa | Asia | Europe
    Which country has the largest population in the world? | India | China | USA
    Which country is home to the city of Timbuktu? | Mali | Niger | Chad
    Which country has the most islands? | Sweden | Indonesia | Philippines
    Which country is shaped like a boot? | Italy | Chile | Norway
    Which country has a maple leaf on its flag? | Canada | Lebanon | USA
    Which country has a cedar tree on its flag? | Lebanon | Canada | Cyprus
    Which country's flag is a red circle on a white background? | Japan | South Korea | Bangladesh
    What colour is the cross on the flag of Switzerland? | White | Red | Blue
    How many stars are on the flag of the USA? | 50 | 52 | 48
    In which country is the Taj Mahal? | India | Pakistan | Bangladesh
    In which city is the Colosseum? | Rome | Athens | Naples
    In which city is the Sagrada Família? | Barcelona | Madrid | Seville
    In which city is the Brandenburg Gate? | Berlin | Munich | Vienna
    In which city is the Little Mermaid statue? | Copenhagen | Oslo | Stockholm
    In which city would you find the Acropolis? | Athens | Rome | Istanbul
    In which city is the Kremlin? | Moscow | St Petersburg | Minsk
    In which city is the Golden Gate Bridge? | San Francisco | Los Angeles | Seattle
    In which city is the Space Needle? | Seattle | Toronto | Chicago
    In which city is the CN Tower? | Toronto | Vancouver | Montreal
    In which city is the Burj Khalifa? | Dubai | Abu Dhabi | Doha
    In which city is Table Mountain? | Cape Town | Johannesburg | Durban
    In which city is Christ the Redeemer? | Rio de Janeiro | São Paulo | Lisbon
    In which country is Machu Picchu? | Peru | Bolivia | Mexico
    In which country is Angkor Wat? | Cambodia | Thailand | Laos
    In which country is the ancient city of Petra? | Jordan | Egypt | Syria
    In which country are the Blue Mountains and Uluru? | Australia | New Zealand | South Africa
    In which country is the Matterhorn, on the border with Italy? | Switzerland | Austria | France
    Which city is known as the Big Apple? | New York | Chicago | Boston
    Which city is known as the Windy City? | Chicago | Wellington | Boston
    Which city is known as the Eternal City? | Rome | Jerusalem | Athens
    Which US state is known as the Sunshine State? | Florida | California | Arizona
    Which US state is the largest by area? | Alaska | Texas | California
    Which US state is made up of islands in the Pacific? | Hawaii | Alaska | Guam
    What is the capital of the US state of Texas? | Austin | Houston | Dallas
    What is the capital of the US state of California? | Sacramento | Los Angeles | San Francisco
    What is the capital of Australia's state of Victoria? | Melbourne | Sydney | Canberra
    What is the currency of Japan? | Yen | Yuan | Won
    What is the currency of India? | Rupee | Rand | Ringgit
    What is the currency of South Africa? | Rand | Rupee | Real
    What is the currency of Brazil? | Real | Peso | Rand
    What is the currency of Switzerland? | Swiss franc | Euro | Swiss mark
    What is the currency of Poland? | Złoty | Forint | Koruna
    What is the currency of Russia? | Rouble | Lira | Krone
    What is the currency of Mexico? | Peso | Real | Dollar
    What is the currency of Turkey? | Lira | Dinar | Euro
    Which language is spoken in Brazil? | Portuguese | Spanish | Brazilian
    Which language has the most native speakers? | Mandarin Chinese | English | Spanish
    What is the official language of Argentina? | Spanish | Portuguese | Italian
    Which two languages are official in Canada? | English and French | English and Spanish | French and Inuktitut
    Which sea lies between Europe and Africa? | Mediterranean | Red Sea | Black Sea
    Which sea separates Saudi Arabia from Africa? | Red Sea | Arabian Sea | Dead Sea
    Which strait separates Europe from Africa at Spain? | Strait of Gibraltar | Bosphorus | Strait of Hormuz
    Which canal links the Mediterranean and the Red Sea? | Suez Canal | Panama Canal | Kiel Canal
    Which canal links the Atlantic and Pacific oceans? | Panama Canal | Suez Canal | Corinth Canal
    What is the largest lake in Africa? | Lake Victoria | Lake Tanganyika | Lake Chad
    Which of the Great Lakes is the largest? | Lake Superior | Lake Michigan | Lake Huron
    Which waterfall lies on the border of the USA and Canada? | Niagara Falls | Angel Falls | Victoria Falls
    What is the world's highest waterfall? | Angel Falls | Niagara Falls | Victoria Falls
    Which mountain range separates Europe and Asia? | Urals | Alps | Carpathians
    Which mountain range runs down the west of South America? | Andes | Rockies | Sierra Madre
    In which mountain range is Mount Everest? | Himalayas | Karakoram | Hindu Kush
    Which country is both in Europe and Asia and has Istanbul as its largest city? | Turkey | Greece | Georgia
    Which island is the largest in the world? | Greenland | New Guinea | Borneo
    Which country owns Greenland? | Denmark | Norway | Iceland
    Which country is Corsica part of? | France | Italy | Spain
    Which country is Sicily part of? | Italy | Greece | Malta
    Which country is Crete part of? | Greece | Cyprus | Turkey
    On which island is the city of Palma? | Majorca | Ibiza | Tenerife
    Which UK city is known as the Granite City? | Aberdeen | Edinburgh | Dundee
    Which UK city is home to the Liver Building? | Liverpool | Manchester | Leeds
    Which UK city is home to Cardiff Castle? | Cardiff | Swansea | Newport
    Which UK city is home to the Titanic Belfast museum? | Belfast | Liverpool | Southampton
    On which river does Newcastle stand? | Tyne | Tees | Wear
    Which English county is known as the Garden of England? | Kent | Surrey | Sussex
    Which ocean lies between Africa and Australia? | Indian | Pacific | Southern
    Which country has the city of Marrakesh? | Morocco | Tunisia | Egypt
    Which country has the city of Kraków? | Poland | Czech Republic | Slovakia
    Which country has the city of Gothenburg? | Sweden | Norway | Denmark
    Which country has the city of Porto? | Portugal | Spain | Brazil
    Which country has the city of Osaka? | Japan | South Korea | China
    Which country has the city of Mumbai? | India | Pakistan | Sri Lanka
    Which country has the city of Auckland? | New Zealand | Australia | Fiji
    Which country has the city of Medellín? | Colombia | Venezuela | Mexico
  ` },
  science: { name: "Science & nature", questions: `
    What is the chemical symbol for water? | H2O | CO2 | O2
    What is the chemical symbol for iron? | Fe | Ir | In
    What is the chemical symbol for silver? | Ag | Si | Au
    What is the chemical symbol for sodium? | Na | So | Sd
    What is the chemical symbol for potassium? | K | P | Po
    What is the chemical symbol for lead? | Pb | Ld | Le
    What is the chemical symbol for oxygen? | O | Ox | Om
    Which element has the atomic number 1? | Hydrogen | Helium | Oxygen
    Which gas makes up most of the Earth's air? | Nitrogen | Oxygen | Carbon dioxide
    Which gas do humans breathe out that plants use? | Carbon dioxide | Oxygen | Nitrogen
    What gas gives balloons their float and makes your voice squeaky? | Helium | Hydrogen | Neon
    What is the boiling point of water in Celsius at sea level? | 100 | 90 | 212
    What is the freezing point of water in Fahrenheit? | 32 | 0 | 12
    What is the closest star to Earth? | The Sun | Proxima Centauri | Sirius
    Which planet is closest to the Sun? | Mercury | Venus | Mars
    Which planet is the largest in our solar system? | Jupiter | Saturn | Neptune
    Which planet is famous for its rings? | Saturn | Mars | Mercury
    Which planet is known as the Red Planet? | Mars | Jupiter | Venus
    Which planet is the hottest in our solar system? | Venus | Mercury | Mars
    How many planets are in our solar system? | 8 | 9 | 7
    What is the name of Earth's natural satellite? | The Moon | Phobos | Titan
    Who was the first person to walk on the Moon? | Neil Armstrong | Buzz Aldrin | Yuri Gagarin
    Who was the first person in space? | Yuri Gagarin | Neil Armstrong | Alan Shepard
    In what year did humans first land on the Moon? | 1969 | 1965 | 1972
    What is the name of the galaxy we live in? | The Milky Way | Andromeda | The Whirlpool
    How long does light from the Sun take to reach Earth? | About 8 minutes | About 8 seconds | About 8 hours
    What force keeps us on the ground? | Gravity | Magnetism | Friction
    Who came up with the theory of relativity? | Albert Einstein | Isaac Newton | Stephen Hawking
    Who is famous for a story about an apple falling and gravity? | Isaac Newton | Galileo | Einstein
    Who developed the theory of evolution by natural selection? | Charles Darwin | Gregor Mendel | Louis Pasteur
    Who discovered penicillin? | Alexander Fleming | Louis Pasteur | Joseph Lister
    Who invented the telephone? | Alexander Graham Bell | Thomas Edison | Nikola Tesla
    Who invented the World Wide Web? | Tim Berners-Lee | Bill Gates | Steve Jobs
    Who is credited with the first practical light bulb in the 1870s? | Thomas Edison | Nikola Tesla | Michael Faraday
    Which scientist won Nobel Prizes in both physics and chemistry? | Marie Curie | Albert Einstein | Niels Bohr
    What is the study of earthquakes called? | Seismology | Geology | Meteorology
    What is the study of weather called? | Meteorology | Astronomy | Ecology
    What is the study of fossils called? | Palaeontology | Archaeology | Anthropology
    What is the study of plants called? | Botany | Zoology | Ecology
    What is the centre of an atom called? | Nucleus | Electron | Proton
    Which particle in an atom has a negative charge? | Electron | Proton | Neutron
    What does DNA stand for? | Deoxyribonucleic acid | Dinitrogen acid | Dual nucleic atom
    What is the pH of pure water? | 7 | 0 | 14
    What is the hardest mineral on the Mohs scale? | Diamond | Corundum | Topaz
    What type of rock is formed from cooled lava? | Igneous | Sedimentary | Metamorphic
    What is the process by which plants make food from sunlight? | Photosynthesis | Respiration | Osmosis
    What is the green pigment in plants called? | Chlorophyll | Melanin | Carotene
    Which part of a plant takes in water from the soil? | Roots | Leaves | Petals
    What do caterpillars turn into? | Butterflies or moths | Beetles | Dragonflies
    What do tadpoles grow into? | Frogs or toads | Newts only | Fish
    Which animal is the largest mammal on land? | African elephant | Hippo | White rhino
    What is a shark's skeleton made of? | Cartilage | Bone | Chitin
    How many arms does a starfish usually have? | 5 | 6 | 8
    Which bird lays the largest eggs? | Ostrich | Emu | Albatross
    Which animal is known for changing colour to blend in? | Chameleon | Gecko | Iguana
    What is the largest species of penguin? | Emperor penguin | King penguin | Gentoo penguin
    Where do polar bears live in the wild? | The Arctic | Antarctica | Both poles
    What do you call an animal that eats only plants? | Herbivore | Carnivore | Omnivore
    What do you call an animal that eats plants and meat? | Omnivore | Herbivore | Carnivore
    What is the largest type of big cat? | Tiger | Lion | Jaguar
    Which sea creature has the largest eyes? | Giant or colossal squid | Blue whale | Swordfish
    What is the fastest bird in a dive? | Peregrine falcon | Golden eagle | Swift
    What is a group of fish called? | School | Pod | Flock
    What is a group of dolphins called? | Pod | School | Herd
    What kind of animal is a flying fox? | Bat | Bird | Squirrel
    Which insect makes a cocoon of silk used for clothing? | Silkworm | Spider | Moth beetle
    What is the hottest layer of the Earth? | Inner core | Mantle | Crust
    What is the name for a scientist who studies stars and planets? | Astronomer | Astrologer | Geologist
    What is the unit of electrical resistance? | Ohm | Volt | Amp
    What is the unit of power named after a Scottish inventor? | Watt | Volt | Joule
    What is measured in decibels? | Sound | Light | Heat
    What is measured in hertz? | Frequency | Voltage | Weight
    What colour light has the longest wavelength we can see? | Red | Violet | Green
    How many colours are in a rainbow, traditionally? | 7 | 6 | 9
    What do you call frozen rain that falls as balls of ice? | Hail | Sleet | Frost
    What type of cloud is tall and brings thunderstorms? | Cumulonimbus | Cirrus | Stratus
    What scale measures the strength of hurricanes? | Saffir-Simpson | Richter | Beaufort
    What scale was used to measure wind speed at sea? | Beaufort | Richter | Kelvin
    What is the main gas in natural gas? | Methane | Propane | Butane
    What metal is liquid at room temperature? | Mercury | Lead | Tin
    Which metal is the best conductor of electricity? | Silver | Copper | Gold
    What does a vet treat? | Animals | Teeth | Eyes
    What part of the body does a dermatologist treat? | Skin | Heart | Feet
    What part of the body does a cardiologist treat? | Heart | Brain | Lungs
    Which organ cleans the blood and makes urine? | Kidneys | Liver | Spleen
    Where in the body is the cornea? | Eye | Ear | Knee
    What is the common name for the clavicle? | Collarbone | Shin bone | Breastbone
    Which disease did Edward Jenner create the first vaccine against? | Smallpox | Polio | Measles
    A lack of which vitamin causes scurvy? | Vitamin C | Vitamin D | Vitamin B12
  ` },
  history: { name: "History", questions: `
    In what year did the Titanic sink? | 1912 | 1905 | 1921
    In what year did World War Two end? | 1945 | 1944 | 1946
    In what year did World War One begin? | 1914 | 1912 | 1918
    In what year did the Berlin Wall fall? | 1989 | 1991 | 1985
    In what year was the Battle of Hastings? | 1066 | 1166 | 1086
    In what year did Christopher Columbus first reach the Americas? | 1492 | 1512 | 1488
    In what year did the Great Fire of London happen? | 1666 | 1606 | 1688
    Who was the first President of the United States? | George Washington | Thomas Jefferson | John Adams
    Who was British Prime Minister for most of World War Two? | Winston Churchill | Neville Chamberlain | Clement Attlee
    Who was the first female Prime Minister of the UK? | Margaret Thatcher | Theresa May | Barbara Castle
    Which queen was on the British throne for 70 years? | Elizabeth II | Victoria | Elizabeth I
    Which king had six wives? | Henry VIII | Henry VII | Edward VI
    Which English queen was known as the Virgin Queen? | Elizabeth I | Mary I | Anne
    Who led the Gunpowder Plot? | Robert Catesby | Guy Fawkes | Thomas Percy
    In which city was President John F. Kennedy assassinated? | Dallas | Houston | Washington
    Who was the French emperor defeated at Waterloo? | Napoleon Bonaparte | Louis XIV | Charles de Gaulle
    In which country was the Battle of Waterloo fought? | Belgium | France | Netherlands
    Which ancient wonder stood in Alexandria? | The Lighthouse | The Colossus | The Hanging Gardens
    Which civilisation built Machu Picchu? | Inca | Aztec | Maya
    Which civilisation had pharaohs? | Ancient Egypt | Ancient Greece | Persia
    Which boy king's tomb was found by Howard Carter in 1922? | Tutankhamun | Ramesses II | Cleopatra
    Who was the first Roman emperor? | Augustus | Julius Caesar | Nero
    Which wall did the Romans build across northern England? | Hadrian's Wall | Antonine Wall | Offa's Dyke
    What was the name of the ship the Pilgrims sailed to America in 1620? | Mayflower | Endeavour | Santa Maria
    What was the name of Captain Cook's first ship to Australia? | Endeavour | Beagle | Bounty
    On which ship did Charles Darwin sail around the world? | HMS Beagle | HMS Victory | HMS Endeavour
    What was the name of Nelson's flagship at Trafalgar? | HMS Victory | HMS Bounty | HMS Belfast
    Who was the leader of the Soviet Union during World War Two? | Joseph Stalin | Vladimir Lenin | Nikita Khrushchev
    Which famous nurse was called The Lady with the Lamp? | Florence Nightingale | Mary Seacole | Edith Cavell
    Who wrote the I Have a Dream speech? | Martin Luther King Jr | Malcolm X | Barack Obama
    Who was South Africa's first black president? | Nelson Mandela | Desmond Tutu | Thabo Mbeki
    Who refused to give up her bus seat in Montgomery in 1955? | Rosa Parks | Harriet Tubman | Maya Angelou
    What was the name of the first artificial satellite? | Sputnik 1 | Explorer 1 | Vostok 1
    Who was the first woman to fly solo across the Atlantic? | Amelia Earhart | Amy Johnson | Bessie Coleman
    Which brothers made the first powered aeroplane flight? | The Wright brothers | The Montgolfier brothers | The Lumière brothers
    Which empire was ruled by Genghis Khan? | Mongol Empire | Ottoman Empire | Persian Empire
    What was the name of the plague that swept Europe in the 1340s? | The Black Death | The Great Pox | The Red Death
    Which tsar of Russia built the city of St Petersburg? | Peter the Great | Ivan the Terrible | Nicholas II
    Who was the last Tsar of Russia? | Nicholas II | Alexander III | Peter III
    In what year did the UK vote to leave the EU? | 2016 | 2015 | 2019
    In what year did the euro enter circulation as notes and coins? | 2002 | 1999 | 2005
    In what year did the 9/11 attacks happen? | 2001 | 2000 | 2003
    Which country did the USA buy Alaska from? | Russia | Canada | Britain
    Who was the US president during the American Civil War? | Abraham Lincoln | Ulysses S. Grant | Andrew Jackson
    Which document was sealed by King John in 1215? | Magna Carta | Domesday Book | Bill of Rights
    What did the Domesday Book record? | Land and property in England | The Black Death | Royal laws
    Which queen led a revolt against the Romans in Britain? | Boudica | Cartimandua | Matilda
    Which famous Scottish king defeated the English at Bannockburn? | Robert the Bruce | William Wallace | Macbeth
    Which Tudor queen was known as Bloody Mary? | Mary I | Mary Queen of Scots | Mary II
    Who was the British monarch during the Battle of Trafalgar? | George III | Victoria | William IV
    Which famous diary was written by a girl hiding in Amsterdam? | The Diary of Anne Frank | The Diary of Samuel Pepys | The Secret Diary of Adrian Mole
    What did suffragettes campaign for? | Votes for women | An end to slavery | Free schools
    Which leader of the suffragettes was born in Manchester? | Emmeline Pankhurst | Emily Davison | Millicent Fawcett
    What was the codename for the D-Day landings? | Operation Overlord | Operation Barbarossa | Operation Market Garden
    In which year was D-Day? | 1944 | 1943 | 1945
    Which city was the first hit by an atomic bomb? | Hiroshima | Nagasaki | Tokyo
    Which explorer led the first expedition to reach the South Pole? | Roald Amundsen | Robert Falcon Scott | Ernest Shackleton
    Who was the first Englishman to sail around the world? | Francis Drake | Walter Raleigh | James Cook
    Which famous Greek wrote about the lost city of Atlantis? | Plato | Homer | Socrates
    Where were the first modern Olympic Games held in 1896? | Athens | Paris | London
    Which Italian city was buried by Mount Vesuvius in AD 79? | Pompeii | Rome | Florence
    Who painted the ceiling of the Sistine Chapel? | Michelangelo | Leonardo da Vinci | Raphael
    In which century did William Shakespeare die? | 17th | 16th | 18th
    Which country gave women the vote first, in 1893? | New Zealand | Finland | Australia
    Which wall divided a German city from 1961 to 1989? | Berlin Wall | Hamburg Wall | Bonn Wall
    Which US president resigned over the Watergate scandal? | Richard Nixon | Gerald Ford | Lyndon Johnson
    Who was the youngest elected US president? | John F. Kennedy | Theodore Roosevelt | Bill Clinton
    What was the first name of the British PM known as the Iron Lady? | Margaret | Theresa | Mary
    Which British PM said We shall fight on the beaches? | Winston Churchill | Clement Attlee | Harold Macmillan
    What was the name of the Viking god of thunder? | Thor | Odin | Loki
    What was the name of the Viking king of the gods? | Odin | Thor | Freyr
    Which was the first country to send a dog into orbit? | Soviet Union | USA | China
    What was the name of the dog sent into orbit in 1957? | Laika | Belka | Strelka
    Which Roman general crossed the Rubicon? | Julius Caesar | Mark Antony | Pompey
    Which Egyptian queen had relationships with Caesar and Mark Antony? | Cleopatra | Nefertiti | Hatshepsut
  ` },
  entertainment: { name: "Film, TV & music", questions: `
    Who directed Jaws and Jurassic Park? | Steven Spielberg | George Lucas | James Cameron
    Who directed Titanic and Avatar? | James Cameron | Steven Spielberg | Ridley Scott
    Who directed the Lord of the Rings films? | Peter Jackson | Guillermo del Toro | Ridley Scott
    Who directed Oppenheimer and Inception? | Christopher Nolan | Denis Villeneuve | David Fincher
    Which film features a shark called Bruce by its crew? | Jaws | Deep Blue Sea | The Meg
    In which film does a character say Here's looking at you, kid? | Casablanca | Gone with the Wind | Citizen Kane
    In The Wizard of Oz, what colour are Dorothy's slippers in the film? | Ruby red | Silver | Gold
    In The Wizard of Oz, what does the Scarecrow want? | A brain | A heart | Courage
    In The Wizard of Oz, what does the Tin Man want? | A heart | A brain | Courage
    What is the name of the lion in The Lion King? | Simba | Mufasa | Scar
    What is the name of the snowman in Frozen? | Olaf | Sven | Kristoff
    What is the name of the cowboy toy in Toy Story? | Woody | Buzz | Jessie
    What kind of fish is Nemo? | Clownfish | Blue tang | Goldfish
    What is the name of Shrek's donkey friend? | Donkey | Eeyore | Benny
    Which Disney film features the song Let It Go? | Frozen | Moana | Tangled
    Which Disney film features the song Hakuna Matata? | The Lion King | Aladdin | The Jungle Book
    Which film features the line May the Force be with you? | Star Wars | Star Trek | Dune
    What is the name of Han Solo's ship in Star Wars? | Millennium Falcon | Slave I | Death Star
    Who is Luke Skywalker's father? | Darth Vader | Obi-Wan Kenobi | Emperor Palpatine
    What is the name of the wizarding school in Harry Potter? | Hogwarts | Durmstrang | Beauxbatons
    Which Hogwarts house is Harry Potter in? | Gryffindor | Slytherin | Ravenclaw
    What position does Harry Potter play in Quidditch? | Seeker | Keeper | Chaser
    What is the name of Harry Potter's owl? | Hedwig | Errol | Pigwidgeon
    Who plays Jack Sparrow in Pirates of the Caribbean? | Johnny Depp | Orlando Bloom | Keanu Reeves
    Who played Iron Man in the Marvel films? | Robert Downey Jr | Chris Evans | Chris Hemsworth
    What is Spider-Man's real name? | Peter Parker | Bruce Wayne | Clark Kent
    What is Batman's real name? | Bruce Wayne | Clark Kent | Tony Stark
    What city does Batman protect? | Gotham City | Metropolis | Star City
    Which planet is Superman from? | Krypton | Vulcan | Mars
    What is the name of the hobbit who carries the One Ring to Mordor? | Frodo Baggins | Bilbo Baggins | Samwise Gamgee
    Which actor played James Bond in Casino Royale (2006)? | Daniel Craig | Pierce Brosnan | Sean Connery
    Who was the first actor to play James Bond in a film? | Sean Connery | Roger Moore | David Niven
    What is James Bond's code number? | 007 | 006 | 009
    In the Back to the Future films, what is the time machine built from? | A DeLorean | A phone box | A Mustang
    Which TV show features the Doctor travelling in the TARDIS? | Doctor Who | Red Dwarf | Blake's 7
    What does TARDIS look like on the outside? | A police box | A phone box | A post box
    Which TV show is set in Albert Square? | EastEnders | Coronation Street | Emmerdale
    Which TV soap is set on Coronation Street in Weatherfield? | Coronation Street | Hollyoaks | Brookside
    In Friends, what is the name of the coffee shop? | Central Perk | Monk's | The Max
    In which TV show do the Dunphys and Pritchetts appear? | Modern Family | The Office | Arrested Development
    Which TV show features Walter White, a chemistry teacher? | Breaking Bad | Ozark | Better Call Saul
    In Game of Thrones, what is the name of the Stark family's home? | Winterfell | King's Landing | Casterly Rock
    Which family lives at 742 Evergreen Terrace? | The Simpsons | The Griffins | The Belchers
    What is the name of the Simpsons' bar owner? | Moe | Barney | Apu
    In which town does SpongeBob SquarePants live? | Bikini Bottom | Coral Cove | Atlantis
    What kind of animal is Peppa? | Pig | Sheep | Rabbit
    Which band sang Bohemian Rhapsody? | Queen | The Beatles | Led Zeppelin
    Who was the lead singer of Queen? | Freddie Mercury | Brian May | Roger Taylor
    Which city were the Beatles from? | Liverpool | Manchester | London
    How many members were in the Beatles? | 4 | 5 | 3
    Who is known as the King of Pop? | Michael Jackson | Elvis Presley | Prince
    Who is known as the King of Rock and Roll? | Elvis Presley | Chuck Berry | Little Richard
    Which singer is known as the Queen of Pop? | Madonna | Kylie Minogue | Lady Gaga
    Which band had hits with Wonderwall and Don't Look Back in Anger? | Oasis | Blur | Pulp
    Which singer released the album 21 with Rolling in the Deep? | Adele | Amy Winehouse | Duffy
    Which singer's fans are called Swifties? | Taylor Swift | Selena Gomez | Katy Perry
    Who sang Shape of You? | Ed Sheeran | Sam Smith | Lewis Capaldi
    Which band was Harry Styles in? | One Direction | The Wanted | Take That
    Which band was Robbie Williams originally in? | Take That | Boyzone | Westlife
    Which Swedish band won Eurovision in 1974 with Waterloo? | ABBA | Roxette | Ace of Base
    Which band sang Smells Like Teen Spirit? | Nirvana | Pearl Jam | Foo Fighters
    Who sang Purple Rain? | Prince | Jimi Hendrix | Stevie Wonder
    Which instrument did Jimi Hendrix famously play? | Electric guitar | Drums | Saxophone
    How many members are in a quartet? | 4 | 3 | 5
    Which composer wrote the Moonlight Sonata? | Beethoven | Mozart | Bach
    Which composer wrote The Four Seasons? | Vivaldi | Handel | Haydn
    Which composer went deaf but kept writing music? | Beethoven | Mozart | Chopin
    What nationality was Mozart? | Austrian | German | Italian
    Who wrote the musical Cats? | Andrew Lloyd Webber | Stephen Sondheim | Tim Rice
    Which musical features the song Defying Gravity? | Wicked | Hamilton | Les Misérables
    Which musical is about the founding father Alexander Hamilton? | Hamilton | Chicago | Rent
    In which city is Broadway? | New York | Los Angeles | Chicago
    What is the name of the award given for films in Hollywood? | Oscar | Emmy | Grammy
    What award is given mainly for music? | Grammy | Emmy | Tony
    What award is given mainly for TV in the USA? | Emmy | Grammy | Bafta
    What award is given mainly for theatre on Broadway? | Tony | Oscar | Olivier
    Which film won the first Academy Award for Best Picture with a non-English language? | Parasite | Roma | Amélie
    Which video game character is a plumber in red overalls? | Mario | Luigi | Wario
    Which video game features Master Chief? | Halo | Destiny | Gears of War
    In which video game do you mine blocks and build with them? | Minecraft | Roblox | Terraria
    Which company makes the PlayStation? | Sony | Microsoft | Nintendo
    Which company makes the Xbox? | Microsoft | Sony | Sega
    Which company made the Game Boy? | Nintendo | Sega | Atari
    What colour is Sonic the Hedgehog? | Blue | Red | Green
    Which yellow character eats dots and avoids ghosts? | Pac-Man | Kirby | Q*bert
    In Pokémon, what type is Pikachu? | Electric | Fire | Normal
    Which game is played on a board of 15x15 squares with letter tiles? | Scrabble | Boggle | Bananagrams
  ` },
  sport: { name: "Sport", questions: `
    How many players are on a basketball team on court? | 5 | 6 | 7
    How many players are on a rugby union team on the pitch? | 15 | 13 | 11
    How many players are on a rugby league team on the pitch? | 13 | 15 | 11
    How many players are on a netball team on court? | 7 | 6 | 9
    How many players are on a cricket team? | 11 | 10 | 12
    How many players are on a volleyball team on court? | 6 | 5 | 7
    How many points is a touchdown worth in American football? | 6 | 7 | 3
    How many points is a try worth in rugby union? | 5 | 4 | 3
    How many balls are in an over in cricket? | 6 | 5 | 8
    What is the maximum break in snooker without free balls? | 147 | 155 | 180
    What is the highest score with three darts? | 180 | 150 | 171
    How many holes are in a standard round of golf? | 18 | 9 | 16
    What is one under par on a golf hole called? | Birdie | Eagle | Bogey
    What is two under par on a golf hole called? | Eagle | Birdie | Albatross
    What is one over par on a golf hole called? | Bogey | Birdie | Double eagle
    What score is called love in tennis? | Zero | Fifteen | Deuce
    What is it called when the score is 40-40 in tennis? | Deuce | Advantage | Love
    Which tennis tournament is played on grass in London? | Wimbledon | French Open | US Open
    Which tennis Grand Slam is played on clay? | French Open | Australian Open | Wimbledon
    How often are the Summer Olympics usually held? | Every 4 years | Every 2 years | Every 3 years
    How many rings are on the Olympic flag? | 5 | 4 | 6
    Which city hosted the 2012 Summer Olympics? | London | Beijing | Rio de Janeiro
    Which city hosted the 2016 Summer Olympics? | Rio de Janeiro | Tokyo | London
    Which city hosted the 2024 Summer Olympics? | Paris | Los Angeles | Tokyo
    Which country won the first FIFA World Cup in 1930? | Uruguay | Brazil | Italy
    Which country has won the most men's FIFA World Cups? | Brazil | Germany | Italy
    Which country won the 2022 men's FIFA World Cup? | Argentina | France | Croatia
    Which country hosted the 2022 men's FIFA World Cup? | Qatar | Russia | Saudi Arabia
    In what year did England win the men's football World Cup? | 1966 | 1970 | 1962
    Which country won the 2023 Women's World Cup? | Spain | England | USA
    Which English football club plays at Anfield? | Liverpool | Everton | Manchester United
    Which English football club plays at Old Trafford? | Manchester United | Manchester City | Leeds United
    Which English football club is nicknamed the Gunners? | Arsenal | Chelsea | West Ham
    Which English football club is nicknamed the Toffees? | Everton | Liverpool | Aston Villa
    Which football club is nicknamed the Magpies? | Newcastle United | Sunderland | Leeds United
    Which Spanish club plays at the Bernabéu? | Real Madrid | Barcelona | Atlético Madrid
    Which Spanish club plays at the Camp Nou? | Barcelona | Real Madrid | Valencia
    Which footballer is nicknamed CR7? | Cristiano Ronaldo | Ronaldinho | Ronaldo Nazário
    Which country is Lionel Messi from? | Argentina | Spain | Uruguay
    How long is a standard football match, not counting extra time? | 90 minutes | 80 minutes | 100 minutes
    How long is a marathon? | 26.2 miles | 24 miles | 30 miles
    Which athlete holds the 100 metres world record? | Usain Bolt | Tyson Gay | Yohan Blake
    What sport is played at Lord's in London? | Cricket | Tennis | Rugby
    What sport is played at Twickenham? | Rugby union | Cricket | Football
    What sport is played at Augusta in the Masters? | Golf | Tennis | Snooker
    Which sport uses the terms spare and strike? | Bowling | Baseball | Darts
    Which sport uses a shuttlecock? | Badminton | Squash | Table tennis
    In which sport would you perform a slam dunk? | Basketball | Volleyball | Netball
    In which sport would you see a scrum? | Rugby | American football | Hockey
    In which sport do players use a puck? | Ice hockey | Lacrosse | Curling
    In which sport do players sweep the ice in front of a stone? | Curling | Bobsleigh | Ice hockey
    In which sport is the Ryder Cup contested? | Golf | Tennis | Sailing
    In which sport is the Ashes contested? | Cricket | Rugby | Rowing
    In which sport is the Stanley Cup awarded? | Ice hockey | Baseball | American football
    In which sport is the Super Bowl the championship game? | American football | Baseball | Basketball
    Which race goes from Putney to Mortlake on the Thames? | The Boat Race | Henley Regatta | The Great River Race
    Which famous horse race is held at Aintree? | The Grand National | The Derby | The Gold Cup
    Which sport is Lewis Hamilton famous for? | Formula One | Rally | MotoGP
    How many Formula One world titles has Lewis Hamilton won? | 7 | 6 | 5
    Which team has won the most Formula One constructors' titles? | Ferrari | McLaren | Williams
    Which country hosts the Monaco Grand Prix? | Monaco | France | Italy
    Which cycling race is famous for its yellow jersey? | Tour de France | Giro d'Italia | Vuelta a España
    What colour jersey does the leader of the Giro d'Italia wear? | Pink | Yellow | Red
    In which sport are there weights called bantam, feather and heavy? | Boxing | Weightlifting | Rowing
    Who was known as The Greatest in boxing? | Muhammad Ali | Mike Tyson | Joe Frazier
    Which martial art's name means the gentle way? | Judo | Karate | Taekwondo
    What is the national sport of Japan? | Sumo wrestling | Judo | Baseball
    Which country invented the sport of rugby? | England | New Zealand | France
    What is the name of the New Zealand rugby union team? | All Blacks | Wallabies | Springboks
    What is the name of the South African rugby union team? | Springboks | All Blacks | Pumas
    What is the name of the Australian rugby union team? | Wallabies | Kangaroos | Springboks
    How many points is the bullseye worth in darts? | 50 | 25 | 100
    How many pins are there in ten-pin bowling? | 10 | 9 | 12
    How many red balls are on a snooker table at the start? | 15 | 10 | 21
    What colour ball is worth the most in snooker? | Black | Pink | Blue
    How many players are on a polo team? | 4 | 6 | 5
    In which sport would you use a foil, épée or sabre? | Fencing | Archery | Polo
    In archery, what colour is the bullseye on a standard target? | Gold | Red | Black
    Which sport is played on a court with a T and a front wall? | Squash | Badminton | Handball
    Which game uses the terms checkmate and castling? | Chess | Draughts | Go
  ` },
  food: { name: "Food & drink", questions: `
    Which country did pizza come from? | Italy | Greece | USA
    Which country does paella come from? | Spain | Portugal | Mexico
    Which country does sushi come from? | Japan | China | Korea
    Which country is haggis from? | Scotland | Ireland | Wales
    Which country does feta cheese come from? | Greece | Italy | Turkey
    Which country does Gouda cheese come from? | Netherlands | Belgium | Switzerland
    Which country does Parmesan cheese come from? | Italy | France | Spain
    Which country does Brie cheese come from? | France | Belgium | Italy
    Which country is the home of the croissant's ancestor, the kipferl? | Austria | France | Germany
    Which English county is Stilton cheese linked to? | Leicestershire | Somerset | Yorkshire
    Which English town gives its name to a famous cheddar? | Cheddar | Wensleydale | Cheshire
    What is the main ingredient in hummus? | Chickpeas | Lentils | Broad beans
    What is the main ingredient in a traditional falafel? | Chickpeas or broad beans | Rice | Potato
    What is tofu made from? | Soya beans | Rice | Wheat
    What is the main ingredient of a Spanish tortilla? | Potato and egg | Corn | Rice
    What vegetable is used to make sauerkraut? | Cabbage | Cucumber | Turnip
    What is a gherkin? | A small pickled cucumber | A pickled onion | A small courgette
    What type of food is a Pink Lady? | Apple | Grape | Pear
    What type of food is a Maris Piper? | Potato | Apple | Carrot
    What type of food is a Scotch bonnet? | Chilli pepper | Mushroom | Plum
    What type of food is basmati? | Rice | Bread | Lentil
    What type of food is penne? | Pasta | Bread | Cheese
    What type of food is ciabatta? | Bread | Pasta | Cheese
    What type of food is chorizo? | Sausage | Cheese | Bread
    What type of food is a naan? | Bread | Curry | Rice dish
    What is the main ingredient in a traditional pesto? | Basil | Spinach | Parsley
    Which nut is used to make marzipan? | Almond | Cashew | Hazelnut
    Which nut is used in Nutella? | Hazelnut | Almond | Walnut
    Which spice gives curry its yellow colour? | Turmeric | Paprika | Cumin
    What is the world's most expensive spice by weight? | Saffron | Vanilla | Cardamom
    Which fruit has its seeds on the outside? | Strawberry | Raspberry | Blueberry
    Which fruit is a cross between a tangerine and a grapefruit or pomelo? | Tangelo | Clementine | Satsuma
    Which fruit is dried to make a prune? | Plum | Grape | Apricot
    Which fruit is dried to make a raisin? | Grape | Plum | Fig
    Which fruit is traditionally used to make marmalade? | Seville orange | Lemon | Lime
    What colour is the flesh of a ripe avocado? | Green and yellow | Orange | White
    Which drink is made from fermented apples? | Cider | Perry | Mead
    Which drink is made from fermented honey? | Mead | Cider | Sake
    Which drink is made from fermented pears? | Perry | Cider | Kombucha
    What is the main ingredient of sake? | Rice | Barley | Potato
    Which spirit is made from agave? | Tequila | Rum | Vodka
    Which spirit is made from sugar cane or molasses? | Rum | Gin | Whisky
    Which berry gives gin its main flavour? | Juniper | Elderberry | Sloe
    Which country is the biggest producer of coffee? | Brazil | Colombia | Ethiopia
    Which drink is made by pouring espresso into steamed milk with lots of foam? | Cappuccino | Americano | Ristretto
    Which country is famous for Darjeeling and Assam tea? | India | China | Sri Lanka
    What is a Bakewell tart flavoured with? | Almond and jam | Lemon | Chocolate
    What is the main ingredient of a meringue, besides sugar? | Egg whites | Egg yolks | Cream
    What is crème brûlée topped with? | Caramelised sugar | Chocolate | Cream
    What type of pastry is used for profiteroles? | Choux | Puff | Filo
    What type of pastry is used for baklava? | Filo | Choux | Shortcrust
    Which dessert's name means pick me up in Italian? | Tiramisu | Panna cotta | Zabaglione
    Which country invented the dish poutine? | Canada | USA | France
    What is the name for Japanese thin buckwheat noodles? | Soba | Udon | Ramen
    What is the Italian word for ice cream? | Gelato | Sorbetto | Granita
    Which vegetable is the main ingredient of borscht? | Beetroot | Cabbage | Carrot
    Which herb is used in tzatziki along with cucumber and yoghurt? | Mint or dill | Basil | Rosemary
    What is a Cornish pasty traditionally filled with? | Beef, potato, swede and onion | Chicken and leek | Cheese and onion
    What sauce is made from egg yolk, butter and lemon juice? | Hollandaise | Béchamel | Aioli
    What is the main ingredient of a béchamel sauce, apart from butter and flour? | Milk | Stock | Tomatoes
    What do you call a tomato sauce with olives, capers and anchovies? | Puttanesca | Arrabbiata | Carbonara
    What meat is traditional in a carbonara? | Guanciale or pancetta | Chicken | Beef
    What is the dish of beef cooked in red wine from Burgundy called? | Boeuf bourguignon | Coq au vin | Cassoulet
  ` },
  words: { name: "Words & language", questions: `
    What does the word bonjour mean in English? | Hello | Goodbye | Thank you
    What does the word gracias mean in English? | Thank you | Please | Goodbye
    What does the word danke mean in English? | Thank you | Hello | Sorry
    What does ciao mean in Italian? | Hello or goodbye | Thank you | Good night
    What does arigato mean in Japanese? | Thank you | Hello | Goodbye
    What does the Hawaiian word aloha mean? | Hello or goodbye | Thank you | Welcome home
    What does the French word fromage mean? | Cheese | Bread | Butter
    What does the Spanish word perro mean? | Dog | Cat | Bird
    What does the German word Hund mean? | Dog | Horse | Chicken
    What is the plural of mouse? | Mice | Mouses | Meese
    What is the plural of cactus? | Cacti | Cactuses only | Cactia
    What is the plural of goose? | Geese | Gooses | Geeses
    What is the opposite of ancient? | Modern | Old | Antique
    What is the opposite of generous? | Mean | Kind | Rich
    What is the opposite of vertical? | Horizontal | Diagonal | Upright
    Which word means a fear of spiders? | Arachnophobia | Agoraphobia | Claustrophobia
    Which word means a fear of enclosed spaces? | Claustrophobia | Agoraphobia | Acrophobia
    Which word means a fear of heights? | Acrophobia | Hydrophobia | Arachnophobia
    What is a word that means the same as another word? | Synonym | Antonym | Homonym
    What is a word that means the opposite of another? | Antonym | Synonym | Acronym
    What is the name for a word formed from initial letters, like NATO? | Acronym | Anagram | Abbreviation
    What does the abbreviation e.g. stand for? | For example | Each given | Exact guess
    What does the abbreviation i.e. mean? | That is | In excess | In example
    What does RSVP ask you to do? | Reply | Arrive early | Dress smartly
    What does the abbreviation ASAP stand for? | As soon as possible | As simple as possible | Always say a prayer
    What does BBC stand for? | British Broadcasting Corporation | British Broadcasting Company | British Board of Communications
    What does NASA stand for? | National Aeronautics and Space Administration | North American Space Agency | National Air and Space Association
    What does the AM in a time stand for? | Ante meridiem | After midnight | Ante morning
    What does UFO stand for? | Unidentified flying object | Unusual flying orb | Unknown flight operation
    What does SOS stand for officially? | Nothing, it's just an easy Morse signal | Save our souls | Save our ship
    How many letters are in the English alphabet? | 26 | 24 | 28
    How many vowels are in the English alphabet (not counting Y)? | 5 | 6 | 4
    Which letter is worth 10 points in English Scrabble along with Z? | Q | X | J
    What is the most common letter in English? | E | A | T
    What do you call a person who collects stamps? | Philatelist | Numismatist | Lepidopterist
    What do you call a person who collects coins? | Numismatist | Philatelist | Bibliophile
    What do you call a person who loves books? | Bibliophile | Francophile | Audiophile
    What is the name for a doctor who treats children? | Paediatrician | Podiatrist | Orthodontist
    What is the name for a doctor who treats feet? | Podiatrist | Paediatrician | Optometrist
    What is the collective noun for a group of geese on the ground? | Gaggle | Skein | Murder
    Which language does the word kindergarten come from? | German | Dutch | Danish
    Which language does the word bungalow come from? | Hindi or Gujarati | Malay | Arabic
    Which language does the word tsunami come from? | Japanese | Chinese | Hawaiian
    Which language does the word ketchup probably come from? | Chinese (Hokkien) | Malay | Hindi
    What is someone from Liverpool called? | Scouser | Geordie | Mancunian
    What is someone from Newcastle called? | Geordie | Scouser | Brummie
    What is someone from Manchester called? | Mancunian | Brummie | Scouser
    What is someone from Birmingham called? | Brummie | Mackem | Geordie
    Which famous detective lived at 221B Baker Street? | Sherlock Holmes | Hercule Poirot | Inspector Morse
    Who wrote Pride and Prejudice? | Jane Austen | Charlotte Brontë | George Eliot
    Who wrote Romeo and Juliet? | William Shakespeare | Christopher Marlowe | Ben Jonson
    Who wrote Oliver Twist? | Charles Dickens | Thomas Hardy | Mark Twain
    Who wrote Nineteen Eighty-Four? | George Orwell | Aldous Huxley | H. G. Wells
    Who wrote the Harry Potter books? | J. K. Rowling | Philip Pullman | Roald Dahl
    Who wrote Charlie and the Chocolate Factory? | Roald Dahl | Enid Blyton | David Walliams
    Who wrote The Hobbit? | J. R. R. Tolkien | C. S. Lewis | Terry Pratchett
    Who wrote The Lion, the Witch and the Wardrobe? | C. S. Lewis | J. R. R. Tolkien | Lewis Carroll
    Who wrote Alice's Adventures in Wonderland? | Lewis Carroll | Roald Dahl | J. M. Barrie
    Who wrote Frankenstein? | Mary Shelley | Bram Stoker | Emily Brontë
    Who wrote Dracula? | Bram Stoker | Mary Shelley | Edgar Allan Poe
    Who wrote The Adventures of Tom Sawyer? | Mark Twain | Jack London | John Steinbeck
    Who wrote War and Peace? | Leo Tolstoy | Fyodor Dostoevsky | Anton Chekhov
    Who wrote Don Quixote? | Miguel de Cervantes | Gabriel García Márquez | Lope de Vega
    Who wrote The Great Gatsby? | F. Scott Fitzgerald | Ernest Hemingway | John Steinbeck
    Who wrote Of Mice and Men? | John Steinbeck | Ernest Hemingway | Harper Lee
    Who wrote To Kill a Mockingbird? | Harper Lee | Truman Capote | Toni Morrison
    Who wrote the Discworld novels? | Terry Pratchett | Neil Gaiman | Douglas Adams
    Who wrote The Hitchhiker's Guide to the Galaxy? | Douglas Adams | Terry Pratchett | Arthur C. Clarke
    In which novel does Captain Ahab hunt a white whale? | Moby-Dick | Treasure Island | The Old Man and the Sea
    In which book does Long John Silver appear? | Treasure Island | Peter Pan | Robinson Crusoe
    Which boy never grows up in J. M. Barrie's story? | Peter Pan | Pinocchio | Christopher Robin
    What is the name of Winnie-the-Pooh's gloomy donkey friend? | Eeyore | Piglet | Tigger
    Which Shakespeare play features the line To be, or not to be? | Hamlet | Macbeth | King Lear
    Which Shakespeare play features three witches? | Macbeth | The Tempest | Othello
    Which Shakespeare character is the Moor of Venice? | Othello | Shylock | Iago
    Who painted The Starry Night? | Vincent van Gogh | Claude Monet | Paul Cézanne
    Who painted the Mona Lisa? | Leonardo da Vinci | Raphael | Michelangelo
    Who painted The Persistence of Memory with its melting clocks? | Salvador Dalí | René Magritte | Pablo Picasso
    Who painted Guernica? | Pablo Picasso | Joan Miró | Salvador Dalí
    Who painted The Scream? | Edvard Munch | Gustav Klimt | Egon Schiele
    Who painted the Water Lilies series? | Claude Monet | Édouard Manet | Pierre-Auguste Renoir
    Who painted The Girl with a Pearl Earring? | Johannes Vermeer | Rembrandt | Frans Hals
    Which artist is famous for paintings of Campbell's soup cans? | Andy Warhol | Roy Lichtenstein | Keith Haring
    Which artist cut off part of his own ear? | Vincent van Gogh | Paul Gauguin | Henri Matisse
    Who sculpted The Thinker? | Auguste Rodin | Michelangelo | Donatello
    Who sculpted the statue of David in Florence? | Michelangelo | Donatello | Bernini
    Which British artist created the Angel of the North? | Antony Gormley | Damien Hirst | Henry Moore
  ` },
};
