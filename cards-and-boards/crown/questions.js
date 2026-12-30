// Questions for ACE Crown Quest, one pack per category. The game server reads this file
// (restart the games server after editing).
//
// One question per line:   Question? | Right answer | Wrong answer | Wrong answer | Wrong answer
// The right answer always goes first; the game shuffles the order. 2 to 4 answers per question.
// Lines starting with # are ignored, except "## hard": every question under it (until "## normal") is a hard
// one, which the Crown question prefers. Don't use the | or ` characters inside a question.
window.CROWN_PACKS = {
  geo: { name: "Geography", questions: `
    What is the capital of Australia? | Canberra | Sydney | Melbourne | Perth
    What is the capital of Canada? | Ottawa | Toronto | Vancouver | Montreal
    What is the capital of Japan? | Tokyo | Kyoto | Osaka | Hiroshima
    What is the capital of Italy? | Rome | Milan | Venice | Naples
    What is the capital of Spain? | Madrid | Barcelona | Seville | Valencia
    What is the capital of Germany? | Berlin | Munich | Frankfurt | Hamburg
    What is the capital of New Zealand? | Wellington | Auckland | Christchurch | Queenstown
    What is the capital of Brazil? | Brasília | Rio de Janeiro | São Paulo | Salvador
    What is the capital of Egypt? | Cairo | Alexandria | Luxor | Giza
    What is the capital of South Korea? | Seoul | Busan | Incheon | Daegu
    What is the capital of Turkey? | Ankara | Istanbul | Izmir | Antalya
    What is the capital of Norway? | Oslo | Bergen | Stockholm | Copenhagen
    What is the capital of Sweden? | Stockholm | Gothenburg | Oslo | Helsinki
    What is the capital of Finland? | Helsinki | Tampere | Turku | Tallinn
    What is the capital of Denmark? | Copenhagen | Aarhus | Oslo | Odense
    What is the capital of Ireland? | Dublin | Cork | Belfast | Galway
    What is the capital of Scotland? | Edinburgh | Glasgow | Aberdeen | Inverness
    What is the capital of Wales? | Cardiff | Swansea | Newport | Bangor
    What is the capital of Argentina? | Buenos Aires | Santiago | Lima | Montevideo
    What is the capital of Chile? | Santiago | Valparaíso | Lima | La Paz
    What is the capital of Peru? | Lima | Cusco | Quito | Bogotá
    What is the capital of Colombia? | Bogotá | Medellín | Cali | Caracas
    What is the capital of Mexico? | Mexico City | Guadalajara | Cancún | Monterrey
    What is the capital of Thailand? | Bangkok | Phuket | Chiang Mai | Hanoi
    What is the capital of Vietnam? | Hanoi | Ho Chi Minh City | Da Nang | Hue
    What is the capital of Greece? | Athens | Sparta | Thessaloniki | Corinth
    What is the capital of Portugal? | Lisbon | Porto | Faro | Madrid
    What is the capital of the Netherlands? | Amsterdam | Rotterdam | The Hague | Utrecht
    What is the capital of Belgium? | Brussels | Antwerp | Bruges | Ghent
    What is the capital of Switzerland? | Bern | Zurich | Geneva | Basel
    What is the capital of Austria? | Vienna | Salzburg | Innsbruck | Graz
    What is the capital of Poland? | Warsaw | Kraków | Gdańsk | Prague
    What is the capital of Russia? | Moscow | Saint Petersburg | Kyiv | Novosibirsk
    What is the capital of China? | Beijing | Shanghai | Hong Kong | Guangzhou
    What is the capital of India? | New Delhi | Mumbai | Kolkata | Bangalore
    What is the capital of Indonesia? | Jakarta | Bali | Surabaya | Bandung
    What is the capital of the Philippines? | Manila | Cebu | Davao | Quezon
    What is the capital of Kenya? | Nairobi | Mombasa | Kampala | Addis Ababa
    Which South African city is home to the country's parliament? | Cape Town | Johannesburg | Durban | Soweto
    What is the capital of Nigeria? | Abuja | Lagos | Kano | Ibadan
    What is the capital of Morocco? | Rabat | Marrakesh | Casablanca | Fez
    What is the capital city of South Australia? | Adelaide | Perth | Darwin | Hobart
    What is the capital city of Queensland? | Brisbane | Cairns | Gold Coast | Townsville
    What is the capital city of Western Australia? | Perth | Fremantle | Broome | Albany
    What is the capital city of Victoria? | Melbourne | Geelong | Ballarat | Bendigo
    What is the capital city of Tasmania? | Hobart | Launceston | Devonport | Burnie
    What is the capital city of the Northern Territory? | Darwin | Alice Springs | Katherine | Tennant Creek
    Which is the largest country by area? | Russia | Canada | China | United States
    What is the smallest country in the world? | Vatican City | Monaco | San Marino | Liechtenstein
    What is the largest hot desert in the world? | Sahara | Gobi | Kalahari | Arabian
    Which country has the most people? | India | China | United States | Indonesia
    Which country is shaped like a boot? | Italy | Greece | Portugal | Chile
    In which city is the Eiffel Tower? | Paris | Lyon | Brussels | Rome
    In which country is Uluru? | Australia | New Zealand | South Africa | Argentina
    In which country is Mount Fuji? | Japan | China | South Korea | Nepal
    Which ocean lies between Africa and Australia? | Indian | Pacific | Atlantic | Southern
    What is the largest ocean on Earth? | Pacific | Atlantic | Indian | Arctic
    How many continents are there? | 7 | 5 | 6 | 8
    What is the currency of Japan? | Yen | Won | Yuan | Ringgit
    What is the currency of the United Kingdom? | Pound sterling | Euro | Dollar | Franc
    What is the currency of India? | Rupee | Rupiah | Baht | Dinar
    What is the currency of Mexico? | Peso | Real | Dollar | Escudo
    Which is the biggest US state? | Alaska | Texas | California | Montana
    Which river flows through London? | Thames | Seine | Danube | Severn
    Which river flows through Paris? | Seine | Loire | Rhine | Rhône
    Which river flows through Egypt? | Nile | Congo | Niger | Zambezi
    Which river flows through Baghdad? | Tigris | Euphrates | Jordan | Nile
    Which city is nicknamed the Big Apple? | New York City | Los Angeles | Chicago | Boston
    Which country has a maple leaf on its flag? | Canada | United States | Switzerland | Austria
    Which country has a red circle on a white flag? | Japan | South Korea | Bangladesh | China
    How many states are in the United States? | 50 | 48 | 52 | 51
    Off which country's coast is the Great Barrier Reef? | Australia | Indonesia | Philippines | Fiji
    Which mountain range is Mount Everest in? | Himalayas | Andes | Alps | Rockies
    What is the tallest mountain above sea level? | Mount Everest | K2 | Kilimanjaro | Mont Blanc
    What is the highest mountain in Africa? | Kilimanjaro | Mount Kenya | Mount Stanley | Table Mountain
    What is the highest mountain on mainland Australia? | Mount Kosciuszko | Mount Bogong | Mount Townsend | Uluru
    In which country is Machu Picchu? | Peru | Mexico | Chile | Bolivia
    In which country are the pyramids of Giza? | Egypt | Mexico | Sudan | Iraq
    In which country is the Taj Mahal? | India | Pakistan | Iran | Bangladesh
    In which city is the Colosseum? | Rome | Athens | Naples | Istanbul
    In which city is the Statue of Liberty? | New York City | Washington, D.C. | Boston | Philadelphia
    In which city is the Sagrada Família basilica? | Barcelona | Madrid | Seville | Valencia
    In which country is the city of Marrakesh? | Morocco | Egypt | Tunisia | Algeria
    Which country is famous for tulips and windmills? | The Netherlands | Denmark | Belgium | Sweden
    What is the largest island in the world (not counting Australia)? | Greenland | New Guinea | Borneo | Madagascar
    Which salty lake between Israel and Jordan lets you float with ease? | The Dead Sea | The Red Sea | The Black Sea | The Caspian Sea
    Which country is directly north of the United States? | Canada | Mexico | Greenland | Russia
    Which country is directly south of the United States? | Mexico | Guatemala | Cuba | Colombia
    What language do most people in Brazil speak? | Portuguese | Spanish | French | Italian
    Which Australian state is an island? | Tasmania | Victoria | Queensland | Western Australia
    Which continent is the coldest? | Antarctica | Asia | Europe | North America
    Which is the largest continent? | Asia | Africa | North America | Europe
    Which country has the city of Rio de Janeiro? | Brazil | Argentina | Portugal | Mexico
    Havana is the capital of which country? | Cuba | Jamaica | Haiti | Puerto Rico
    Which two countries share the longest border in the world? | Canada and the United States | Russia and China | Argentina and Chile | India and China
    Which country is the island of Bali part of? | Indonesia | Malaysia | Thailand | The Philippines
    Which country is Sicily part of? | Italy | Greece | Spain | Malta
    Which European country has the city of Barcelona? | Spain | Portugal | Italy | France
    Which strait separates Spain from Morocco? | The Strait of Gibraltar | The Bosphorus | The Strait of Hormuz | The Dover Strait
    Which canal links the Atlantic and Pacific Oceans? | Panama Canal | Suez Canal | Kiel Canal | Corinth Canal
    Which canal links the Mediterranean and the Red Sea? | Suez Canal | Panama Canal | Kiel Canal | Grand Canal
    On which continent is the Amazon rainforest? | South America | Africa | Asia | Central America
    Which US state is made up of islands in the Pacific? | Hawaii | Alaska | California | Florida
    What is the largest city in Australia by population? | Sydney | Melbourne | Brisbane | Perth
    In which Australian state is Kangaroo Island? | South Australia | Western Australia | Victoria | Tasmania
    What is the name of the opal-mining town in South Australia where people live underground? | Coober Pedy | Broken Hill | Roxby Downs | Port Augusta
    Which beachside Adelaide suburb is famous for its jetty and tram? | Glenelg | Henley Beach | Brighton | Semaphore
    Which country has the most volcanoes? | Indonesia | Japan | Iceland | Italy
    What is the longest river in Europe? | Volga | Danube | Rhine | Thames
    Which mountain range runs down the western side of South America? | Andes | Rockies | Alps | Urals
    Which country is home to the city of Dubai? | United Arab Emirates | Saudi Arabia | Qatar | Oman
    What is the capital of the United States? | Washington, D.C. | New York City | Philadelphia | Boston
    Which African country was formerly called Abyssinia? | Ethiopia | Somalia | Eritrea | Sudan
    Which line of latitude runs around the middle of the Earth? | The equator | The Tropic of Cancer | The prime meridian | The Arctic Circle
    Through which English town does the prime meridian run? | Greenwich | Oxford | Cambridge | Dover
    Which country's flag features a cedar tree? | Lebanon | Cyprus | Canada | Israel
    # Added Dec 2026
    What is the largest island in the Mediterranean Sea? | Sicily | Sardinia | Cyprus | Crete
    Which country has the most natural lakes? | Canada | Finland | Russia | Sweden
    What is the capital of Pakistan? | Islamabad | Karachi | Lahore | Peshawar
    Which Australian state is Uluru in? | Northern Territory | South Australia | Western Australia | Queensland
    Lake Titicaca lies on the border of Peru and which country? | Bolivia | Chile | Ecuador | Brazil
    Which desert covers much of Mongolia and northern China? | Gobi | Kalahari | Atacama | Thar
    Which country is home to the city of Timbuktu? | Mali | Niger | Chad | Senegal
    Which Australian city is on the River Torrens? | Adelaide | Perth | Brisbane | Darwin
    Which US state has the most people? | California | Texas | Florida | New York
    The Andes run down the western side of which continent? | South America | North America | Africa | Asia
    What is the smallest Australian state by area? | Tasmania | Victoria | South Australia | New South Wales
    Which country owns Greenland? | Denmark | Norway | Iceland | Canada
    In which country is the Atacama Desert? | Chile | Peru | Argentina | Mexico

    ## hard  (Dec 29: harder questions; the Crown question prefers these)
    What is the capital of Kazakhstan? | Astana | Almaty | Tashkent | Bishkek
    What is the capital of Mongolia? | Ulaanbaatar | Hohhot | Almaty | Bishkek
    What is the deepest lake in the world? | Lake Baikal | Lake Tanganyika | The Caspian Sea | Lake Superior
    Which country has the longest coastline in the world? | Canada | Russia | Indonesia | Australia
    What is the capital of the Canadian province of British Columbia? | Victoria | Vancouver | Kelowna | Surrey
    Which river forms much of the border between the United States and Mexico? | Rio Grande | Colorado | Pecos | Gila
    What is the highest waterfall in the world? | Angel Falls | Victoria Falls | Niagara Falls | Iguazu Falls
    In which country is the city of Tbilisi? | Georgia | Armenia | Azerbaijan | Turkey
    What is the largest inland body of water in the world? | The Caspian Sea | The Aral Sea | Lake Superior | Lake Victoria
    What is the longest river in Asia? | Yangtze | Mekong | Ganges | Yellow River
    Which country is completely surrounded by South Africa? | Lesotho | Eswatini | Botswana | Namibia
    What is the capital of Iceland? | Reykjavík | Akureyri | Tórshavn | Nuuk
    What is the largest salt lake in Australia? | Kati Thanda-Lake Eyre | Lake Torrens | Lake Gairdner | Lake Frome
    What is the capital of Myanmar? | Naypyidaw | Yangon | Mandalay | Bago
    Which strait separates Asia from North America? | The Bering Strait | The Torres Strait | The Strait of Magellan | The Davis Strait
    Which strait separates mainland Australia from Tasmania? | Bass Strait | Torres Strait | Cook Strait | Spencer Gulf
    What is the capital of Nepal? | Kathmandu | Pokhara | Thimphu | Lhasa
    Counting its overseas territories, which country covers the most time zones? | France | Russia | The United States | The United Kingdom
    Which is the southernmost national capital city in the world? | Wellington | Canberra | Buenos Aires | Montevideo
    Which river flows through Vienna, Budapest and Belgrade? | Danube | Rhine | Vltava | Elbe
    In which country is the Okavango Delta? | Botswana | Zambia | Namibia | Angola
    Which gulf lies between the Eyre and Yorke peninsulas in South Australia? | Spencer Gulf | Gulf St Vincent | Gulf of Carpentaria | Great Australian Bight
    What is the capital of Ethiopia? | Addis Ababa | Nairobi | Asmara | Khartoum
    Which is the largest of North America's Great Lakes? | Lake Superior | Lake Michigan | Lake Huron | Lake Erie
  ` },

  ent: { name: "Entertainment", questions: `
    In Breaking Bad, what is the name of the chemistry teacher? | Walter White | Jesse Pinkman | Saul Goodman | Hank Schrader
    In Stranger Things, what is the name of the town? | Hawkins | Derry | Riverdale | Twin Peaks
    What is the name of Shrek's wife? | Fiona | Cinderella | Rapunzel | Belle
    In Toy Story, what is the name of the cowboy? | Woody | Buzz | Jessie | Bullseye
    In Toy Story, what is the name of the space ranger? | Buzz Lightyear | Woody | Zurg | Rex
    Who directed Jaws and E.T.? | Steven Spielberg | George Lucas | James Cameron | Ridley Scott
    Who directed Titanic and Avatar? | James Cameron | Steven Spielberg | Christopher Nolan | Peter Jackson
    Who directed Oppenheimer and Inception? | Christopher Nolan | Denis Villeneuve | Quentin Tarantino | David Fincher
    Who directed the 2023 Barbie movie? | Greta Gerwig | Sofia Coppola | Kathryn Bigelow | Olivia Wilde
    Which New Zealand director made The Lord of the Rings films? | Peter Jackson | Taika Waititi | Jane Campion | Lee Tamahori
    What is the name of the wizarding school in Harry Potter? | Hogwarts | Durmstrang | Beauxbatons | Ilvermorny
    In Harry Potter, which house is Harry in? | Gryffindor | Slytherin | Hufflepuff | Ravenclaw
    Who played Harry Potter in the films? | Daniel Radcliffe | Rupert Grint | Elijah Wood | Tom Felton
    Where must the One Ring be destroyed in The Lord of the Rings? | Mount Doom | Rivendell | Isengard | Minas Tirith
    What does Thanos wear to hold the Infinity Stones? | The Infinity Gauntlet | The Tesseract | The Mjolnir Glove | The Eye of Agamotto
    Which actor played Iron Man in the Marvel films? | Robert Downey Jr. | Chris Evans | Chris Hemsworth | Mark Ruffalo
    Which Australian actor played Thor? | Chris Hemsworth | Liam Hemsworth | Hugh Jackman | Russell Crowe
    Which Australian actor played Wolverine? | Hugh Jackman | Chris Hemsworth | Heath Ledger | Eric Bana
    What metal is Captain America's shield made of? | Vibranium | Adamantium | Uru | Titanium
    What is Spider-Man's real name? | Peter Parker | Bruce Wayne | Clark Kent | Tony Stark
    What is Batman's real name? | Bruce Wayne | Clark Kent | Peter Parker | Oliver Queen
    What is Superman's home planet? | Krypton | Vulcan | Tatooine | Gallifrey
    In which city does Batman fight crime? | Gotham City | Metropolis | Star City | Central City
    Which Australian actor won an Oscar for playing the Joker in The Dark Knight? | Heath Ledger | Hugh Jackman | Geoffrey Rush | Russell Crowe
    Who played the Joker in the 2019 film Joker? | Joaquin Phoenix | Heath Ledger | Jared Leto | Jack Nicholson
    In The Simpsons, what is the name of the town? | Springfield | Shelbyville | Quahog | South Park
    What is the name of the family in Family Guy? | The Griffins | The Simpsons | The Belchers | The Smiths
    What breed of dog is Bluey? | Blue Heeler | Kelpie | Border Collie | Dingo
    In which city is Bluey set? | Brisbane | Sydney | Melbourne | Adelaide
    In which country is Squid Game set? | South Korea | Japan | China | Thailand
    In Game of Thrones, which house's words are Winter Is Coming? | Stark | Lannister | Targaryen | Baratheon
    In Friends, what is the name of the coffee shop? | Central Perk | Monk's Café | MacLaren's | Luke's
    In The Office (US), what is the name of the paper company? | Dunder Mifflin | Wernham Hogg | Sabre | Staples
    What kind of fish is Nemo? | Clownfish | Blue tang | Goldfish | Angelfish
    What kind of fish is Dory? | Blue tang | Clownfish | Pufferfish | Swordfish
    In The Lion King, what is the name of Simba's evil uncle? | Scar | Mufasa | Rafiki | Zazu
    In Frozen, what is the name of the snowman? | Olaf | Sven | Kristoff | Hans
    In Star Wars, who is Luke Skywalker's father? | Darth Vader | Obi-Wan Kenobi | Emperor Palpatine | Han Solo
    In Star Wars, what is the name of Han Solo's ship? | Millennium Falcon | Star Destroyer | X-wing | Slave I
    What is the name of Han Solo's tall, hairy co-pilot? | Chewbacca | Yoda | R2-D2 | Jabba
    Who voices Donkey in Shrek? | Eddie Murphy | Chris Rock | Kevin Hart | Will Smith
    What is the name of the boss the Minions work for in Despicable Me? | Gru | Vector | Dr Nefario | Scarlet
    In Up, what lifts Carl's house into the sky? | Balloons | A tornado | A rocket | A giant bird
    Who is the captain of the Black Pearl in Pirates of the Caribbean? | Jack Sparrow | Hector Barbossa | Davy Jones | Will Turner
    In The Matrix, which colour pill does Neo take? | Red | Blue | Green | Yellow
    In Back to the Future, what car is the time machine? | DeLorean | Mustang | Corvette | Beetle
    In Jurassic Park, on which island is the park? | Isla Nublar | Skull Island | Amity Island | Isla Sorna
    What was the first full-length animated feature film from Disney? | Snow White and the Seven Dwarfs | Cinderella | Pinocchio | Bambi
    Which studio made Toy Story, the first fully computer-animated feature film? | Pixar | DreamWorks | Disney Animation | Blue Sky
    Which Mad Max film came out in 2015? | Mad Max: Fury Road | Mad Max: Beyond Thunderdome | The Road Warrior | Furiosa
    What is the name of the street in the Aussie soap Neighbours? | Ramsay Street | Summer Bay | Wisteria Lane | Coronation Street
    Where is the Aussie soap Home and Away set? | Summer Bay | Ramsay Street | Erinsborough | Bondi
    Which Aussie crocodile expert was known as the Crocodile Hunter? | Steve Irwin | Paul Hogan | Bindi Irwin | Malcolm Douglas
    Which 1986 film starred Paul Hogan as a crocodile hunter from the outback? | Crocodile Dundee | Mad Max | The Man from Snowy River | Wolf Creek
    What award is given for films at the Academy Awards? | An Oscar | An Emmy | A Grammy | A Tony
    What award is given for music? | A Grammy | An Oscar | An Emmy | A BAFTA
    What award is given for television in the US? | An Emmy | An Oscar | A Grammy | A Tony
    Which singer is known as the King of Pop? | Michael Jackson | Elvis Presley | Prince | Justin Timberlake
    Which singer is known as the King of Rock and Roll? | Elvis Presley | Michael Jackson | Chuck Berry | Little Richard
    Which band were known as the Fab Four? | The Beatles | The Rolling Stones | Queen | The Who
    From which city did The Beatles come? | Liverpool | London | Manchester | Birmingham
    Who was the lead singer of Queen? | Freddie Mercury | Brian May | Mick Jagger | David Bowie
    Who is the lead singer of the Rolling Stones? | Mick Jagger | Keith Richards | Freddie Mercury | Roger Daltrey
    Which Australian rock band recorded Highway to Hell? | AC/DC | INXS | Midnight Oil | Cold Chisel
    Which Australian singer had hits with Can't Get You Out of My Head and Spinning Around? | Kylie Minogue | Delta Goodrem | Natalie Imbruglia | Dannii Minogue
    Which Australian singer had a worldwide hit with Chandelier? | Sia | Kylie Minogue | Tones and I | Vance Joy
    Which Australian busker had a huge hit with Dance Monkey? | Tones and I | Sia | Amy Shark | Vance Joy
    Which Australian band had a hit with Never Tear Us Apart? | INXS | AC/DC | Crowded House | Men at Work
    Which singer's fans are called Swifties? | Taylor Swift | Selena Gomez | Katy Perry | Ariana Grande
    Which singer released the album 21 and the song Rolling in the Deep? | Adele | Amy Winehouse | Florence Welch | Duffy
    Which rapper's real name is Marshall Mathers? | Eminem | Drake | Kanye West | Snoop Dogg
    Which K-pop group has members called RM, Jin, Suga, J-Hope, Jimin, V and Jungkook? | BTS | BLACKPINK | EXO | Stray Kids
    Which singer had a huge 2012 hit with Gangnam Style? | PSY | Jay Park | G-Dragon | Rain
    Which singer sang Shape of You and Perfect? | Ed Sheeran | Sam Smith | Lewis Capaldi | Shawn Mendes
    Which singer became famous after being discovered on YouTube as a teenager in 2008? | Justin Bieber | Shawn Mendes | Harry Styles | Ed Sheeran
    Which band did Harry Styles first become famous in? | One Direction | The Wanted | Take That | 5 Seconds of Summer
    Which Australian band had members Luke, Michael, Calum and Ashton? | 5 Seconds of Summer | One Direction | The Vamps | Hanson
    Which singer is known as the Queen of Pop? | Madonna | Lady Gaga | Britney Spears | Beyoncé
    Which company created the Super Mario series? | Nintendo | Sega | Sony | Atari
    What is the name of Mario's brother? | Luigi | Wario | Toad | Yoshi
    What is Mario's job? | Plumber | Carpenter | Electrician | Chef
    What colour is Sonic the Hedgehog? | Blue | Red | Green | Yellow
    What is the name of the hero in The Legend of Zelda? | Link | Zelda | Ganon | Epona
    What type of Pokémon is Pikachu? | Electric | Fire | Normal | Psychic
    Which Pokémon is number one in the Pokédex? | Bulbasaur | Pikachu | Charmander | Mew
    Which company makes Fortnite? | Epic Games | Riot Games | Activision | EA
    What do players ride to drop into the Fortnite island? | The Battle Bus | The Sky Barge | The Drop Ship | The Party Plane
    In which game do you mine, craft and fight Creepers? | Minecraft | Terraria | Roblox | Fortnite
    Which company makes League of Legends and Valorant? | Riot Games | Blizzard | Valve | Epic Games
    In which city is Grand Theft Auto V set? | Los Santos | Liberty City | Vice City | San Fierro
    What is the name of the bad guys in Among Us? | Impostors | Traitors | Spies | Mafia
    In which country was Tetris created? | The Soviet Union | Japan | The United States | The United Kingdom
    How many ghosts chase Pac-Man? | 4 | 3 | 5 | 6
    Which company makes the PlayStation? | Sony | Microsoft | Nintendo | Sega
    Which company makes the Xbox? | Microsoft | Sony | Nintendo | Valve
    What is the name of the green-armoured hero of Halo? | Master Chief | Commander Shepard | Marcus Fenix | Doomguy
    What is the currency in Roblox? | Robux | V-Bucks | Coins | Gems
    In Animal Crossing, what is the name of the raccoon who sells you a house? | Tom Nook | Isabelle | K.K. Slider | Blathers
    Which streaming service released Stranger Things? | Netflix | Disney+ | Prime Video | Stan
    Which streaming service is home to The Mandalorian? | Disney+ | Netflix | Prime Video | Apple TV+
    In which TV show do contestants try to outwit, outplay and outlast on an island? | Survivor | Big Brother | The Amazing Race | Love Island
    Which Aussie TV show has tradies renovating houses for prize money? | The Block | House Rules | Grand Designs | Better Homes and Gardens
    Which Aussie cooking show was judged for years by Gary Mehigan, George Calombaris and Matt Preston? | MasterChef Australia | My Kitchen Rules | Iron Chef | Hell's Kitchen
    # Added Dec 2026
    Which band released the album Abbey Road? | The Beatles | The Rolling Stones | Pink Floyd | Queen
    Who sang Purple Rain? | Prince | Michael Jackson | David Bowie | Stevie Wonder
    Which Pixar film features a rat who wants to be a chef? | Ratatouille | Coco | Up | Luca
    In The Lion King, what is the name of Simba's father? | Mufasa | Scar | Rafiki | Zazu
    Who played Jack Sparrow in Pirates of the Caribbean? | Johnny Depp | Orlando Bloom | Geoffrey Rush | Brad Pitt
    Which film features the line "I'll be back"? | The Terminator | Die Hard | Rambo | Predator
    In which fictional country is Black Panther set? | Wakanda | Genovia | Latveria | Zamunda
    Who voices Woody in Toy Story? | Tom Hanks | Tim Allen | Billy Crystal | Robin Williams
    Which TV series is set in the fictional continent of Westeros? | Game of Thrones | The Witcher | The Wheel of Time | Vikings
    Which Australian soap is set on Ramsay Street? | Neighbours | Home and Away | Packed to the Rafters | Offspring
    Which Australian soap is set in Summer Bay? | Home and Away | Neighbours | Heartbreak High | Blue Heelers
    Which Nintendo character is a pink puffball? | Kirby | Jigglypuff | Yoshi | Toad
    In Minecraft, what green mob explodes when it gets close? | Creeper | Zombie | Enderman | Slime
    Which game series features Master Chief? | Halo | Gears of War | Destiny | Call of Duty
    Which band was Freddie Mercury the singer of? | Queen | The Who | Led Zeppelin | Genesis
    Which film won the first ever Academy Award for Best Animated Feature? | Shrek | Toy Story | Finding Nemo | Monsters, Inc.
    Which streaming show features the Upside Down? | Stranger Things | Dark | The OA | Wednesday

    ## hard  (Dec 29: harder questions; the Crown question prefers these)
    Which film was the first not in English to win the Academy Award for Best Picture? | Parasite | Roma | Life Is Beautiful | Crouching Tiger, Hidden Dragon
    Who composed the music for Star Wars and Jaws? | John Williams | Hans Zimmer | Howard Shore | Danny Elfman
    Who composed the music for Inception and Interstellar? | Hans Zimmer | John Williams | Ludwig Göransson | Ennio Morricone
    In which year was the first Toy Story film released? | 1995 | 1993 | 1998 | 2001
    Which 1927 film was the first feature with synchronised spoken dialogue? | The Jazz Singer | Metropolis | Wings | Sunrise
    Which Australian director made Moulin Rouge! and Elvis? | Baz Luhrmann | George Miller | Peter Weir | Phillip Noyce
    Which Australian director made the Mad Max films? | George Miller | Baz Luhrmann | Peter Weir | Phillip Noyce
    What is the name of the newspaper Clark Kent works for? | The Daily Planet | The Daily Bugle | The Gotham Gazette | The Metropolis Star
    Who created the character Mario? | Shigeru Miyamoto | Hideo Kojima | Satoru Iwata | Hironobu Sakaguchi
    Which studio made The Witcher 3: Wild Hunt? | CD Projekt Red | BioWare | Bethesda | FromSoftware
    Which studio made Elden Ring and Dark Souls? | FromSoftware | CD Projekt Red | Capcom | Square Enix
    Which TV series follows the Roy family and their media empire? | Succession | Billions | Industry | Mad Men
    In Breaking Bad, what alias does Walter White use? | Heisenberg | Schrödinger | Oppenheimer | Einstein
    Which band released the albums OK Computer and Kid A? | Radiohead | Coldplay | Muse | Blur
    What is Lady Gaga's real first name? | Stefani | Katheryn | Robyn | Alecia
    Which Australian band had a 1983 worldwide hit with Down Under? | Men at Work | INXS | Midnight Oil | Hunters & Collectors
    Which film features the computer HAL 9000? | 2001: A Space Odyssey | Alien | Blade Runner | The Terminator
    Which actor voiced Batman in Batman: The Animated Series and the Arkham games? | Kevin Conroy | Mark Hamill | Will Arnett | Troy Baker
    Which actor played James Bond in the most official Eon Productions films? | Roger Moore | Sean Connery | Daniel Craig | Pierce Brosnan
    Which TV comedy is set in the parks department of Pawnee, Indiana? | Parks and Recreation | The Office | Community | Brooklyn Nine-Nine
    Which Studio Ghibli film features a Catbus? | My Neighbor Totoro | Spirited Away | Kiki's Delivery Service | Ponyo
    Who directed Spirited Away? | Hayao Miyazaki | Isao Takahata | Makoto Shinkai | Mamoru Hosoda
    Which video game console sold more than any other in the 2000s, over 150 million units? | PlayStation 2 | Wii | Xbox 360 | GameCube
    What was Pixar's first feature film after Toy Story? | A Bug's Life | Monsters, Inc. | Toy Story 2 | Finding Nemo
  ` },

  history: { name: "History", questions: `
    Who was the first emperor of Rome? | Augustus | Julius Caesar | Nero | Caligula
    In which year did Christopher Columbus first reach the Americas? | 1492 | 1488 | 1501 | 1520
    In which year was the Battle of Hastings? | 1066 | 1086 | 1016 | 1166
    Who won the Battle of Hastings? | William the Conqueror | Harold Godwinson | Edward the Confessor | Alfred the Great
    Which king of England had six wives? | Henry VIII | Henry VII | Edward VI | Richard III
    Which charter, sealed by King John in 1215, limited the king's power? | Magna Carta | Domesday Book | Bill of Rights | Act of Union
    In which year did the French Revolution begin? | 1789 | 1776 | 1799 | 1815
    Which French queen was executed during the French Revolution? | Marie Antoinette | Joséphine | Catherine de' Medici | Eleanor of Aquitaine
    Who was defeated at the Battle of Waterloo in 1815? | Napoleon Bonaparte | The Duke of Wellington | Louis XVI | Horatio Nelson
    In which year was the American Declaration of Independence adopted? | 1776 | 1789 | 1765 | 1812
    Who was the US president during the American Civil War? | Abraham Lincoln | Ulysses S. Grant | Andrew Johnson | James Buchanan
    Which plague killed around a third of Europe's people in the 1300s? | The Black Death | Smallpox | Cholera | Spanish flu
    Who led the Soviet Union during World War II? | Joseph Stalin | Vladimir Lenin | Nikita Khrushchev | Leon Trotsky
    Which Anglo-Saxon king of Wessex fought off the Vikings and is called the Great? | Alfred | Æthelred | Edward | Cnut
    Which ancient wonder was a giant statue at the harbour of Rhodes? | The Colossus | The Lighthouse | The Hanging Gardens | The Mausoleum
    Whose tomb did Howard Carter find in Egypt's Valley of the Kings in 1922? | Tutankhamun | Ramesses II | Khufu | Akhenaten
    Which queen of Egypt was allied with Julius Caesar and Mark Antony? | Cleopatra | Nefertiti | Hatshepsut | Nefertari
    Which Roman town was buried by the eruption of Mount Vesuvius in AD 79? | Pompeii | Ostia | Ravenna | Carthage
    Which Carthaginian general crossed the Alps with war elephants? | Hannibal | Hamilcar | Scipio | Spartacus
    Who founded the Mongol Empire? | Genghis Khan | Kublai Khan | Attila the Hun | Tamerlane
    Which Norse explorer is thought to have reached North America around the year 1000? | Leif Erikson | Erik the Red | Ragnar Lothbrok | Harald Hardrada
    In which year did the Great Fire of London happen? | 1666 | 1605 | 1688 | 1702
    What did Guy Fawkes and his plotters try to blow up in 1605? | The Houses of Parliament | The Tower of London | St Paul's Cathedral | Buckingham Palace
    Who was queen of England when the Spanish Armada was defeated in 1588? | Elizabeth I | Mary I | Victoria | Anne
    Which explorer led the first expedition to sail around the world, though he died on the way? | Ferdinand Magellan | Francis Drake | Vasco da Gama | James Cook
    Who was the first European to sail to India around the south of Africa? | Vasco da Gama | Christopher Columbus | Ferdinand Magellan | John Cabot
    Who brought printing with movable type to Europe around 1450? | Johannes Gutenberg | William Caxton | Martin Luther | Leonardo da Vinci
    Who started the Protestant Reformation in 1517? | Martin Luther | John Calvin | Henry VIII | Thomas Cranmer
    Whose assassination in 1914 sparked World War I? | Archduke Franz Ferdinand | Tsar Nicholas II | Kaiser Wilhelm II | King Edward VII
    Which country did Germany invade on 1 September 1939, starting World War II in Europe? | Poland | France | Belgium | Norway
    Which US naval base did Japan attack in December 1941? | Pearl Harbor | San Diego | Midway | Norfolk
    What was the code name for the Allied invasion of Normandy in 1944? | Operation Overlord | Operation Barbarossa | Operation Market Garden | Operation Sea Lion
    Who was the first woman to be UK prime minister? | Margaret Thatcher | Theresa May | Barbara Castle | Indira Gandhi
    Who led India's non-violent campaign for independence from Britain? | Mahatma Gandhi | Jawaharlal Nehru | Muhammad Ali Jinnah | Subhas Chandra Bose
    In which year did India gain independence? | 1947 | 1950 | 1939 | 1962
    Who was freed from prison in 1990 and became South Africa's president in 1994? | Nelson Mandela | Desmond Tutu | F. W. de Klerk | Thabo Mbeki
    Who gave the I Have a Dream speech in Washington in 1963? | Martin Luther King Jr. | Malcolm X | John F. Kennedy | Frederick Douglass
    Which people built the city of Tenochtitlan, where Mexico City is today? | Aztecs | Maya | Inca | Olmecs
    Which Spanish conquistador brought down the Aztec Empire? | Hernán Cortés | Francisco Pizarro | Juan Ponce de León | Hernando de Soto
    Under which Chinese dynasty was most of today's Great Wall built? | Ming | Qin | Han | Tang
    Which Chinese emperor was buried with the Terracotta Army? | Qin Shi Huang | Kublai Khan | Puyi | Wu of Han
    Which Macedonian king conquered the Persian Empire? | Alexander the Great | Philip II | Darius III | Leonidas
    Which Spartan king led the stand at Thermopylae in 480 BC? | Leonidas | Xerxes | Pericles | Themistocles
    Who was assassinated on the Ides of March in 44 BC? | Julius Caesar | Augustus | Mark Antony | Pompey
    What was the network of trade routes linking China with the Mediterranean called? | The Silk Road | The Amber Road | The Royal Road | The Salt Road
    In which country did the Industrial Revolution begin? | Great Britain | France | Germany | United States
    Which nurse was called the Lady with the Lamp in the Crimean War? | Florence Nightingale | Mary Seacole | Edith Cavell | Clara Barton
    What was the name of the first artificial satellite, launched in 1957? | Sputnik 1 | Vostok 1 | Explorer 1 | Luna 1
    In which year did the Soviet Union break up? | 1991 | 1989 | 1985 | 1995
    Which US president resigned after the Watergate scandal? | Richard Nixon | Gerald Ford | Lyndon B. Johnson | Jimmy Carter
    In which year did World War II end? | 1945 | 1944 | 1946 | 1939
    In which year did World War I begin? | 1914 | 1912 | 1916 | 1918
    In which year did World War I end? | 1918 | 1917 | 1919 | 1920
    In which year did humans first land on the Moon? | 1969 | 1965 | 1972 | 1959
    In which year did the Berlin Wall fall? | 1989 | 1991 | 1985 | 1979
    In which year did the Titanic sink? | 1912 | 1905 | 1918 | 1923
    Who was the first President of the United States? | George Washington | Abraham Lincoln | Thomas Jefferson | John Adams
    Who was the first person to travel into space? | Yuri Gagarin | Neil Armstrong | Alan Shepard | John Glenn
    Who was the first person to walk on the Moon? | Neil Armstrong | Buzz Aldrin | Yuri Gagarin | Michael Collins
    Which ship carried the Pilgrims to America in 1620? | Mayflower | Endeavour | Santa Maria | Beagle
    Who was the British prime minister for most of World War II? | Winston Churchill | Neville Chamberlain | Clement Attlee | Anthony Eden
    Which British queen reigned for 70 years? | Elizabeth II | Victoria | Elizabeth I | Anne
    Who is credited with inventing the telephone? | Alexander Graham Bell | Thomas Edison | Nikola Tesla | Guglielmo Marconi
    Who invented the World Wide Web? | Tim Berners-Lee | Bill Gates | Steve Jobs | Alan Turing
    Which wall did the Romans build across northern England? | Hadrian's Wall | Offa's Dyke | The Antonine Wall | The Great Wall
    In which country did the ancient Olympic Games begin? | Greece | Italy | Egypt | France
    Who made the first powered aeroplane flight in 1903? | The Wright brothers | The Montgolfier brothers | Charles Lindbergh | Amelia Earhart
    Who was the first woman to fly solo across the Atlantic? | Amelia Earhart | Amy Johnson | Bessie Coleman | Valentina Tereshkova
    Who was the first woman in space? | Valentina Tereshkova | Sally Ride | Amelia Earhart | Mae Jemison
    Who sailed the Endeavour to the east coast of Australia in 1770? | James Cook | Abel Tasman | Matthew Flinders | William Dampier
    In which year did the First Fleet arrive at Sydney Cove? | 1788 | 1770 | 1801 | 1756
    In which year did Australia's colonies federate into one country? | 1901 | 1888 | 1915 | 1927
    Who was Australia's first prime minister? | Edmund Barton | Robert Menzies | Alfred Deakin | John Curtin
    In which year did women in South Australia win the right to vote? | 1894 | 1902 | 1920 | 1856
    Which Australian bushranger wore homemade armour in his last stand at Glenrowan? | Ned Kelly | Ben Hall | Captain Thunderbolt | Mad Dan Morgan
    On which Turkish peninsula did Anzac troops land in 1915? | Gallipoli | Crimea | Sinai | Peloponnese
    What date is Anzac Day? | 25 April | 11 November | 26 January | 1 July
    What date is Remembrance Day? | 11 November | 25 April | 6 June | 8 May
    Which Dutch explorer gave his name to Tasmania? | Abel Tasman | Willem Janszoon | Dirk Hartog | Jan Carstenszoon
    Which gold rush town in Victoria saw the Eureka Stockade rebellion in 1854? | Ballarat | Bendigo | Castlemaine | Beechworth
    Which US president was assassinated in Dallas in 1963? | John F. Kennedy | Abraham Lincoln | William McKinley | Lyndon B. Johnson
    Who was the first African American president of the United States? | Barack Obama | Joe Biden | Colin Powell | Jesse Jackson
    In which city did the Titanic begin its maiden voyage? | Southampton | Liverpool | Belfast | New York
    Which famous ship sank after hitting an iceberg? | Titanic | Lusitania | Britannic | Bismarck
    What was the name of the ship Charles Darwin sailed on? | HMS Beagle | HMS Victory | HMS Bounty | HMS Endeavour
    On which ship was there a famous mutiny in 1789? | HMS Bounty | HMS Beagle | HMS Victory | HMS Endeavour
    Which admiral died at the Battle of Trafalgar? | Horatio Nelson | Francis Drake | Lord Howe | Cuthbert Collingwood
    Which English king was beheaded in 1649? | Charles I | Charles II | James I | Henry VIII
    Who led the Parliament side in the English Civil War and became Lord Protector? | Oliver Cromwell | Thomas Cromwell | Charles II | Guy Fawkes
    Which queen was the longest-reigning monarch of the 1800s in Britain? | Victoria | Anne | Mary | Elizabeth I
    Which wall divided a German city from 1961 to 1989? | The Berlin Wall | Hadrian's Wall | The Iron Curtain Wall | The Western Wall
    What was the name of the US program that put people on the Moon? | Apollo | Gemini | Mercury | Artemis
    Which Apollo mission was the first to land people on the Moon? | Apollo 11 | Apollo 8 | Apollo 13 | Apollo 1
    Which Apollo mission had to abort its Moon landing after an explosion? | Apollo 13 | Apollo 11 | Apollo 12 | Apollo 17
    In which country did the Chernobyl nuclear disaster happen? | Ukraine (then in the Soviet Union) | Russia | Belarus | Poland
    In which year did the September 11 attacks happen? | 2001 | 1999 | 2003 | 2000
    Which empire built the Colosseum? | Roman | Greek | Ottoman | Byzantine
    What was the capital of the Byzantine Empire? | Constantinople | Rome | Athens | Alexandria
    What is Constantinople called today? | Istanbul | Ankara | Athens | Cairo
    Which city was the capital of the Aztec Empire? | Tenochtitlan | Cusco | Chichen Itza | Teotihuacan
    Which empire had its capital at Cusco? | Inca | Aztec | Maya | Olmec
    Which ancient wonder still stands today? | The Great Pyramid of Giza | The Colossus of Rhodes | The Hanging Gardens of Babylon | The Lighthouse of Alexandria
    Who was the Egyptian god of the dead, often shown with a jackal's head? | Anubis | Ra | Horus | Osiris
    What did ancient Egyptians use to write on, made from a reed? | Papyrus | Parchment | Vellum | Bamboo
    What was the name of the stone that helped decode Egyptian hieroglyphs? | The Rosetta Stone | The Blarney Stone | The Stone of Scone | The Moonstone
    What were Viking warships called? | Longships | Galleons | Triremes | Junks
    Which Mongol ruler founded the Yuan dynasty in China? | Kublai Khan | Genghis Khan | Ogedei Khan | Batu Khan
    Which Italian explorer's travels to China were written up around 1300? | Marco Polo | Christopher Columbus | Amerigo Vespucci | John Cabot
    After which explorer are the Americas named? | Amerigo Vespucci | Christopher Columbus | John Cabot | Ferdinand Magellan
    Who was the French military leader who crowned himself emperor in 1804? | Napoleon Bonaparte | Louis XIV | Charles de Gaulle | Louis XVI
    Which French king was known as the Sun King? | Louis XIV | Louis XVI | Charles VII | Henry IV
    Which French teenager led armies in the Hundred Years' War? | Joan of Arc | Marie Antoinette | Catherine de' Medici | Eleanor of Aquitaine
    Which war was fought between the North and South of the United States? | The American Civil War | The War of 1812 | The Revolutionary War | The Mexican War
    Which war ended with the fall of Saigon in 1975? | The Vietnam War | The Korean War | World War II | The Gulf War
    Which country did the US drop atomic bombs on in 1945? | Japan | Germany | Korea | China
    On which two cities were atomic bombs dropped? | Hiroshima and Nagasaki | Tokyo and Osaka | Kyoto and Kobe | Hiroshima and Tokyo
    Which Allied leader was US president when World War II began? | Franklin D. Roosevelt | Harry Truman | Herbert Hoover | Dwight Eisenhower
    What was the name of the Nazi leader of Germany? | Adolf Hitler | Heinrich Himmler | Benito Mussolini | Erwin Rommel
    Who was Italy's fascist leader during World War II? | Benito Mussolini | Francisco Franco | Adolf Hitler | Giuseppe Garibaldi
    Whose diary, written while hiding in Amsterdam, became famous after World War II? | Anne Frank | Eva Braun | Corrie ten Boom | Sophie Scholl
    Which British codebreaking centre cracked the Enigma code? | Bletchley Park | Whitehall | Scotland Yard | Greenwich
    What was the Cold War rivalry between? | The USA and the Soviet Union | Britain and France | China and Japan | Germany and Italy
    Which crisis in 1962 brought the US and Soviet Union close to nuclear war? | The Cuban Missile Crisis | The Berlin Airlift | The Suez Crisis | The Bay of Pigs
    In which year did Nelson Mandela become South Africa's president? | 1994 | 1990 | 1989 | 2000
    Who was the last Tsar of Russia? | Nicholas II | Alexander III | Peter the Great | Ivan the Terrible
    In which year did the Russian Revolution happen? | 1917 | 1905 | 1921 | 1914
    Who led the Bolsheviks in the Russian Revolution? | Vladimir Lenin | Joseph Stalin | Leon Trotsky | Nicholas II
    Which Roman emperor is said to have fiddled while Rome burned? | Nero | Caligula | Augustus | Trajan
    Which emperor made Christianity legal in the Roman Empire? | Constantine | Nero | Augustus | Hadrian
    What language did the ancient Romans speak? | Latin | Greek | Italian | Aramaic
    Who was the Greek philosopher who taught Alexander the Great? | Aristotle | Plato | Socrates | Pythagoras
    Which ancient city was destroyed by a wooden horse trick? | Troy | Sparta | Athens | Carthage
    What was the name of the period of 'rebirth' in art and learning in Europe from the 1300s? | The Renaissance | The Enlightenment | The Reformation | The Middle Ages
    Which plague-ridden century saw the Black Death reach Europe? | The 14th century (1300s) | The 12th century | The 16th century | The 10th century
    What were the wars between Christians and Muslims over the Holy Land in the Middle Ages called? | The Crusades | The Hundred Years' War | The Wars of the Roses | The Reconquista
    Which English wars were fought between the houses of York and Lancaster? | The Wars of the Roses | The Hundred Years' War | The English Civil War | The Barons' War
    Who was the last Anglo-Saxon king of England? | Harold Godwinson | Alfred the Great | Edward the Confessor | Æthelred
    In which year did Elizabeth II die? | 2022 | 2021 | 2020 | 2023
    Who became King of the United Kingdom in 2022? | Charles III | William V | George VII | Edward IX
    Which famous civil rights figure refused to give up her bus seat in 1955? | Rosa Parks | Harriet Tubman | Maya Angelou | Coretta Scott King
    In which decade did the internet become widely used at home? | The 1990s | The 1970s | The 1980s | The 2000s
    In which year was the first iPhone released? | 2007 | 2005 | 2009 | 2010
    # Added Dec 2026
    Which Allied landing began on 6 June 1944? | D-Day | Operation Market Garden | Gallipoli | Dunkirk
    Which empire was ruled by Genghis Khan? | Mongol Empire | Ottoman Empire | Persian Empire | Mughal Empire
    Which country gifted the Statue of Liberty to the United States? | France | Britain | Spain | Italy
    Which pharaoh built the Great Pyramid of Giza? | Khufu | Tutankhamun | Ramesses II | Cleopatra
    Which 1854 rebellion on the Ballarat goldfields was over miners' licences? | Eureka Stockade | Rum Rebellion | Castle Hill | Lambing Flat
    Which Australian governor was overthrown in the 1808 Rum Rebellion? | William Bligh | Arthur Phillip | Lachlan Macquarie | John Hunter
    In which year did the Gallipoli landing take place? | 1915 | 1914 | 1916 | 1918
    Which empire was ruled from Constantinople until 1453? | Byzantine Empire | Holy Roman Empire | Mongol Empire | Persian Empire
    Which document begins "We the People"? | The US Constitution | The Declaration of Independence | The Magna Carta | The Bill of Rights
    In which battle was Napoleon finally defeated in 1815? | Waterloo | Trafalgar | Austerlitz | Leipzig
    Who was the Mexica (Aztec) emperor when Cortés arrived? | Moctezuma II | Cuauhtémoc | Atahualpa | Pachacuti
    Which treaty officially ended World War I with Germany? | Treaty of Versailles | Treaty of Paris | Treaty of Ghent | Treaty of Rome
    Which Australian prime minister disappeared while swimming in 1967? | Harold Holt | John Gorton | Robert Menzies | William McMahon
    Which country was ruled by the Tudors? | England | Scotland | France | Spain

    ## hard  (Dec 29: harder questions; the Crown question prefers these)
    Who commanded the First Fleet and became the first Governor of New South Wales? | Arthur Phillip | James Cook | Lachlan Macquarie | William Bligh
    In which year was South Australia founded as a British province? | 1836 | 1788 | 1851 | 1901
    Which empire was ruled by Suleiman the Magnificent? | The Ottoman Empire | The Mughal Empire | The Safavid Empire | The Byzantine Empire
    In which year did Constantinople fall to the Ottomans? | 1453 | 1204 | 1492 | 1529
    Which war was ended by the Peace of Westphalia in 1648? | The Thirty Years' War | The Hundred Years' War | The Seven Years' War | The Wars of the Roses
    In which year was the last Western Roman emperor deposed? | AD 476 | AD 410 | AD 330 | AD 527
    Who led the first expedition to reach the South Pole, in 1911? | Roald Amundsen | Robert Falcon Scott | Ernest Shackleton | Douglas Mawson
    Which Adelaide geologist led the 1911-14 Australasian Antarctic Expedition? | Douglas Mawson | Ernest Shackleton | John McDouall Stuart | Charles Sturt
    Which explorers died on their 1861 expedition to cross Australia from south to north? | Burke and Wills | Hume and Hovell | Blaxland and Lawson | Lewis and Clark
    Which ship did James Cook command on his second voyage to the Pacific? | HMS Resolution | HMS Endeavour | HMS Beagle | HMS Bounty
    Who was the first woman to fly solo from England to Australia, in 1930? | Amy Johnson | Amelia Earhart | Nancy Bird Walton | Jean Batten
    Which explorer first crossed Australia from south to north and returned alive, in 1862? | John McDouall Stuart | Charles Sturt | Ludwig Leichhardt | Edward John Eyre
    Which dynasty ruled China from 1644 until 1912? | Qing | Ming | Song | Yuan
    Who was the first emperor of a unified China? | Qin Shi Huang | Kublai Khan | Liu Bang | Sun Yat-sen
    Which battle of 1805 ended Napoleon's hopes of invading Britain? | Trafalgar | Austerlitz | Waterloo | the Nile
    Which Australian prime minister was dismissed by the Governor-General in 1975? | Gough Whitlam | Malcolm Fraser | Bob Hawke | John Gorton
    Which Mughal emperor built the Taj Mahal? | Shah Jahan | Akbar | Aurangzeb | Babur
    Who was the mother of Queen Elizabeth I? | Anne Boleyn | Catherine of Aragon | Jane Seymour | Catherine Parr
    In which ancient city were the Hanging Gardens said to be? | Babylon | Nineveh | Ur | Persepolis
    Which civilisation built Angkor Wat? | The Khmer Empire | The Ayutthaya Kingdom | The Majapahit Empire | The Champa Kingdom
    In which year did the Sydney Harbour Bridge open? | 1932 | 1923 | 1938 | 1956
    Who was the first Aboriginal Australian elected to federal parliament, in 1971? | Neville Bonner | Charles Perkins | Eddie Mabo | Ken Wyatt
  ` },

  arts: { name: "Arts & Literature", questions: `
    Who painted the Mona Lisa? | Leonardo da Vinci | Michelangelo | Raphael | Vincent van Gogh
    Who painted The Starry Night? | Vincent van Gogh | Claude Monet | Pablo Picasso | Salvador Dalí
    Who painted the ceiling of the Sistine Chapel? | Michelangelo | Leonardo da Vinci | Raphael | Donatello
    Which artist cut off part of his own ear? | Vincent van Gogh | Pablo Picasso | Claude Monet | Edvard Munch
    Who painted The Scream? | Edvard Munch | Vincent van Gogh | Gustav Klimt | Francisco Goya
    Who painted The Persistence of Memory, with its melting clocks? | Salvador Dalí | René Magritte | Pablo Picasso | Joan Miró
    Which Spanish artist co-founded Cubism? | Pablo Picasso | Salvador Dalí | Francisco Goya | Diego Velázquez
    Which French painter is famous for his water lilies? | Claude Monet | Édouard Manet | Paul Cézanne | Edgar Degas
    Who painted Girl with a Pearl Earring? | Johannes Vermeer | Rembrandt | Jan van Eyck | Frans Hals
    Which pop artist painted Campbell's soup cans? | Andy Warhol | Roy Lichtenstein | Keith Haring | Jackson Pollock
    Which artist was famous for dripping and splashing paint on huge canvases? | Jackson Pollock | Mark Rothko | Andy Warhol | Henri Matisse
    Who painted The Last Supper? | Leonardo da Vinci | Michelangelo | Raphael | Caravaggio
    Who sculpted the statue of David in Florence? | Michelangelo | Donatello | Bernini | Rodin
    Who sculpted The Thinker? | Auguste Rodin | Michelangelo | Henry Moore | Antonio Canova
    Which secretive street artist shredded his own painting at an auction in 2018? | Banksy | Shepard Fairey | Keith Haring | Jean-Michel Basquiat
    In which museum does the Mona Lisa hang? | The Louvre | The Prado | The Uffizi | The British Museum
    In which city is the Louvre? | Paris | Rome | Madrid | London
    What are the three primary colours of paint? | Red, yellow and blue | Red, green and blue | Green, orange and purple | Black, white and red
    What colour do you get by mixing blue and yellow paint? | Green | Purple | Orange | Brown
    What colour do you get by mixing red and white paint? | Pink | Orange | Purple | Peach
    What is a painting of fruit, flowers or objects called? | A still life | A landscape | A portrait | A fresco
    What is a painting done on wet plaster called? | A fresco | A mosaic | A tapestry | A sketch
    Who wrote Romeo and Juliet? | William Shakespeare | Charles Dickens | Jane Austen | Mark Twain
    Who wrote Hamlet? | William Shakespeare | Christopher Marlowe | Ben Jonson | John Milton
    In which Shakespeare play does a Scottish lord kill King Duncan? | Macbeth | Hamlet | King Lear | Othello
    Which Shakespeare play features a prince of Denmark? | Hamlet | Macbeth | Othello | The Tempest
    In which English town was Shakespeare born? | Stratford-upon-Avon | London | Oxford | Canterbury
    What was the name of Shakespeare's famous London theatre? | The Globe | The Rose | The Old Vic | The Swan
    Who wrote Harry Potter? | J.K. Rowling | Roald Dahl | C.S. Lewis | J.R.R. Tolkien
    Who wrote The Lord of the Rings? | J.R.R. Tolkien | C.S. Lewis | George R.R. Martin | Terry Pratchett
    Who wrote The Hobbit? | J.R.R. Tolkien | C.S. Lewis | Roald Dahl | Philip Pullman
    Who wrote The Chronicles of Narnia? | C.S. Lewis | J.R.R. Tolkien | Lewis Carroll | Philip Pullman
    Who wrote Charlie and the Chocolate Factory? | Roald Dahl | Enid Blyton | David Walliams | Dr. Seuss
    Who wrote Matilda and The BFG? | Roald Dahl | Enid Blyton | Beatrix Potter | Judy Blume
    Who wrote Pride and Prejudice? | Jane Austen | Charlotte Brontë | Emily Brontë | Mary Shelley
    Who wrote Jane Eyre? | Charlotte Brontë | Emily Brontë | Jane Austen | George Eliot
    Who wrote Wuthering Heights? | Emily Brontë | Charlotte Brontë | Anne Brontë | Jane Austen
    Who wrote A Christmas Carol? | Charles Dickens | Lewis Carroll | Oscar Wilde | Thomas Hardy
    Who wrote Oliver Twist? | Charles Dickens | Thomas Hardy | Mark Twain | Charles Kingsley
    Who wrote Frankenstein? | Mary Shelley | Bram Stoker | Edgar Allan Poe | H.G. Wells
    Who wrote Dracula? | Bram Stoker | Mary Shelley | Edgar Allan Poe | Oscar Wilde
    Who wrote Nineteen Eighty-Four? | George Orwell | Aldous Huxley | Ray Bradbury | H.G. Wells
    Who wrote Animal Farm? | George Orwell | Aldous Huxley | John Steinbeck | William Golding
    Who wrote The Great Gatsby? | F. Scott Fitzgerald | Ernest Hemingway | John Steinbeck | Mark Twain
    Who wrote To Kill a Mockingbird? | Harper Lee | Toni Morrison | Maya Angelou | Truman Capote
    Who wrote The Adventures of Tom Sawyer? | Mark Twain | Jack London | Herman Melville | Charles Dickens
    Who wrote Moby-Dick? | Herman Melville | Jack London | Mark Twain | Nathaniel Hawthorne
    Which captain hunts the white whale in Moby-Dick? | Captain Ahab | Captain Hook | Captain Nemo | Captain Flint
    Who wrote The War of the Worlds? | H.G. Wells | Jules Verne | Arthur C. Clarke | Isaac Asimov
    Who wrote Twenty Thousand Leagues Under the Seas? | Jules Verne | H.G. Wells | Robert Louis Stevenson | Arthur Conan Doyle
    Who wrote Treasure Island? | Robert Louis Stevenson | Daniel Defoe | Jonathan Swift | Walter Scott
    Who wrote Robinson Crusoe? | Daniel Defoe | Jonathan Swift | Robert Louis Stevenson | Henry Fielding
    Who wrote Gulliver's Travels? | Jonathan Swift | Daniel Defoe | Lewis Carroll | John Bunyan
    Who created the detective Sherlock Holmes? | Arthur Conan Doyle | Agatha Christie | Edgar Allan Poe | Raymond Chandler
    What is the name of Sherlock Holmes's friend and assistant? | Dr Watson | Inspector Lestrade | Moriarty | Mycroft
    Who created the detective Hercule Poirot? | Agatha Christie | Arthur Conan Doyle | Dorothy L. Sayers | P.D. James
    Who wrote The Hunger Games? | Suzanne Collins | Veronica Roth | Stephenie Meyer | Cassandra Clare
    Who wrote the Twilight books? | Stephenie Meyer | Suzanne Collins | Anne Rice | Rick Riordan
    Who wrote A Game of Thrones? | George R.R. Martin | J.R.R. Tolkien | Robert Jordan | Brandon Sanderson
    Who wrote the Percy Jackson books? | Rick Riordan | Cressida Cowell | Eoin Colfer | Anthony Horowitz
    Who wrote the Diary of a Wimpy Kid books? | Jeff Kinney | Dav Pilkey | Andy Griffiths | Liz Pichon
    Which Australian author writes the Treehouse books with Terry Denton? | Andy Griffiths | Paul Jennings | Morris Gleitzman | Andy Lee
    Who wrote the children's book The Very Hungry Caterpillar? | Eric Carle | Dr. Seuss | Maurice Sendak | Julia Donaldson
    Who wrote The Cat in the Hat? | Dr. Seuss | Eric Carle | Roald Dahl | Shel Silverstein
    Who wrote The Gruffalo? | Julia Donaldson | Eric Carle | Mo Willems | Roald Dahl
    Who wrote Where the Wild Things Are? | Maurice Sendak | Dr. Seuss | Eric Carle | Shel Silverstein
    Who wrote Possum Magic? | Mem Fox | May Gibbs | Graeme Base | Jackie French
    Which Australian author created Snugglepot and Cuddlepie? | May Gibbs | Mem Fox | Norman Lindsay | Ethel Turner
    Which Australian poet wrote The Man from Snowy River? | Banjo Paterson | Henry Lawson | Dorothea Mackellar | C.J. Dennis
    Which Banjo Paterson poem became Australia's best-known folk song? | Waltzing Matilda | Advance Australia Fair | Click Go the Shears | Botany Bay
    In which book does a girl called Alice fall down a rabbit hole? | Alice's Adventures in Wonderland | The Wizard of Oz | Peter Pan | The Secret Garden
    Who wrote Alice's Adventures in Wonderland? | Lewis Carroll | J.M. Barrie | L. Frank Baum | Kenneth Grahame
    Who wrote Peter Pan? | J.M. Barrie | Lewis Carroll | A.A. Milne | Kenneth Grahame
    Who wrote Winnie-the-Pooh? | A.A. Milne | Beatrix Potter | Kenneth Grahame | Lewis Carroll
    Who created Peter Rabbit? | Beatrix Potter | A.A. Milne | Enid Blyton | Kenneth Grahame
    In The Wizard of Oz, what colour is the road Dorothy follows? | Yellow | Red | Green | Gold
    In which city does Romeo and Juliet take place? | Verona | Venice | Florence | Rome
    Which Greek poet is said to have written the Iliad and the Odyssey? | Homer | Sophocles | Virgil | Plato
    Who is the hero of the Odyssey, trying to get home after the Trojan War? | Odysseus | Achilles | Hercules | Perseus
    Who wrote The Divine Comedy? | Dante Alighieri | Giovanni Boccaccio | Petrarch | Virgil
    Who wrote Don Quixote? | Miguel de Cervantes | Gabriel García Márquez | Lope de Vega | Jorge Luis Borges
    Who wrote War and Peace? | Leo Tolstoy | Fyodor Dostoevsky | Anton Chekhov | Ivan Turgenev
    Who wrote Les Misérables? | Victor Hugo | Alexandre Dumas | Gustave Flaubert | Émile Zola
    Who wrote The Three Musketeers? | Alexandre Dumas | Victor Hugo | Jules Verne | Molière
    What is a word that means the same as another word called? | A synonym | An antonym | A homophone | An acronym
    What is a word that means the opposite of another word called? | An antonym | A synonym | A homonym | A prefix
    What do you call a word that reads the same backwards, like level? | A palindrome | An anagram | A homophone | An acronym
    What is a three-line Japanese poem with 5, 7 and 5 syllables called? | A haiku | A sonnet | A limerick | A tanka
    How many lines does a sonnet have? | 14 | 12 | 10 | 16
    What is a funny five-line poem with an AABBA rhyme called? | A limerick | A haiku | A sonnet | An ode
    How many strings does a standard guitar have? | 6 | 4 | 5 | 7
    How many strings does a violin usually have? | 4 | 5 | 6 | 3
    How many keys does a standard piano have? | 88 | 76 | 92 | 64
    Which composer wrote the Moonlight Sonata? | Ludwig van Beethoven | Wolfgang Amadeus Mozart | Johann Sebastian Bach | Frédéric Chopin
    Which composer kept writing music after going deaf? | Ludwig van Beethoven | Wolfgang Amadeus Mozart | Franz Schubert | Johannes Brahms
    Which composer wrote The Four Seasons? | Antonio Vivaldi | Johann Sebastian Bach | George Frideric Handel | Joseph Haydn
    Which child prodigy composed The Magic Flute? | Wolfgang Amadeus Mozart | Ludwig van Beethoven | Franz Liszt | Felix Mendelssohn
    Which Russian composer wrote the music for Swan Lake and The Nutcracker? | Pyotr Ilyich Tchaikovsky | Sergei Rachmaninoff | Igor Stravinsky | Nikolai Rimsky-Korsakov
    Which famous building in Sydney is a performing arts venue with sail-shaped roofs? | Sydney Opera House | Sydney Harbour Bridge | Luna Park | The Rocks
    Which Danish architect designed the Sydney Opera House? | Jørn Utzon | Frank Gehry | Le Corbusier | Frank Lloyd Wright
    What is the name of the famous ballet about a girl who turns into a swan? | Swan Lake | Giselle | Coppélia | The Firebird
    What musical term means to play loudly? | Forte | Piano | Largo | Allegro
    What musical term means to play softly? | Piano | Forte | Presto | Crescendo
    Which family of instruments do the trumpet and trombone belong to? | Brass | Woodwind | Strings | Percussion
    Which family of instruments does the flute belong to? | Woodwind | Brass | Strings | Percussion
    What traditional Aboriginal wind instrument is made from a hollowed log? | Didgeridoo | Boomerang | Clapsticks | Bullroarer
    Which art movement is Salvador Dalí linked with? | Surrealism | Impressionism | Cubism | Pop Art
    Which art movement is Claude Monet linked with? | Impressionism | Surrealism | Cubism | Baroque
    Who wrote The Diary of a Young Girl, written while hiding during World War II? | Anne Frank | Etty Hillesum | Malala Yousafzai | Corrie ten Boom
    In which city is the Rijksmuseum, home to many Rembrandts? | Amsterdam | Brussels | Berlin | Copenhagen
    # Added Dec 2026
    Who wrote the poem My Country ("I love a sunburnt country")? | Dorothea Mackellar | Banjo Paterson | Henry Lawson | Judith Wright
    Who wrote The Lion, the Witch and the Wardrobe? | C. S. Lewis | J. R. R. Tolkien | Philip Pullman | Lewis Carroll
    Which Agatha Christie detective is Belgian? | Hercule Poirot | Miss Marple | Sherlock Holmes | Inspector Morse
    Who wrote Crime and Punishment? | Fyodor Dostoevsky | Leo Tolstoy | Nikolai Gogol | Alexander Pushkin
    Who wrote The Catcher in the Rye? | J. D. Salinger | Jack Kerouac | John Steinbeck | Harper Lee
    Who wrote One Hundred Years of Solitude? | Gabriel García Márquez | Jorge Luis Borges | Isabel Allende | Pablo Neruda
    Who wrote Brave New World? | Aldous Huxley | George Orwell | Ray Bradbury | Anthony Burgess
    Who wrote Fahrenheit 451? | Ray Bradbury | George Orwell | Isaac Asimov | Philip K. Dick
    Who wrote The Old Man and the Sea? | Ernest Hemingway | John Steinbeck | Herman Melville | Jack London
    Who wrote Of Mice and Men? | John Steinbeck | Ernest Hemingway | William Faulkner | Mark Twain
    Who painted The Birth of Venus? | Sandro Botticelli | Titian | Raphael | Leonardo da Vinci
    Who painted The Night Watch? | Rembrandt | Johannes Vermeer | Peter Paul Rubens | Frans Hals
    Who painted Guernica? | Pablo Picasso | Salvador Dalí | Joan Miró | Henri Matisse
    Who painted The Kiss, covered in gold leaf? | Gustav Klimt | Egon Schiele | Edvard Munch | Alphonse Mucha
    Who painted American Gothic? | Grant Wood | Edward Hopper | Norman Rockwell | Andrew Wyeth
    Who painted Nighthawks? | Edward Hopper | Grant Wood | Jackson Pollock | Mark Rothko
    Who painted the Ned Kelly series of 1946 and 1947? | Sidney Nolan | Arthur Boyd | Albert Tucker | Russell Drysdale
    Who composed the opera Madama Butterfly? | Giacomo Puccini | Giuseppe Verdi | Gioachino Rossini | Georges Bizet
    Who composed the opera Carmen? | Georges Bizet | Giuseppe Verdi | Jules Massenet | Charles Gounod

    ## hard  (Dec 29: harder questions; the Crown question prefers these)
    Who painted The Garden of Earthly Delights? | Hieronymus Bosch | Pieter Bruegel the Elder | Jan van Eyck | Albrecht Dürer
    Which Australian wrote the novel The Thorn Birds? | Colleen McCullough | Kate Grenville | Patrick White | Tim Winton
    Which Australian won the Nobel Prize in Literature in 1973? | Patrick White | Peter Carey | Les Murray | Thomas Keneally
    Which Australian author wrote Schindler's Ark? | Thomas Keneally | Peter Carey | Richard Flanagan | Tim Winton
    Which Australian novelist wrote Cloudstreet? | Tim Winton | Peter Carey | Christos Tsiolkas | Markus Zusak
    Who wrote The Book Thief? | Markus Zusak | John Boyne | Liane Moriarty | Morris Gleitzman
    Who wrote the epic poem Paradise Lost? | John Milton | Geoffrey Chaucer | Edmund Spenser | William Blake
    In which city is the Uffizi Gallery? | Florence | Rome | Venice | Milan
    In which city is the Prado museum? | Madrid | Barcelona | Lisbon | Seville
    What is the name of the narrator of Moby-Dick? | Ishmael | Ahab | Queequeg | Starbuck
    In Animal Farm, what kind of animal is Napoleon? | A pig | A horse | A dog | A goat
    Which poet wrote Do Not Go Gentle into That Good Night? | Dylan Thomas | W. B. Yeats | T. S. Eliot | Seamus Heaney
    Which Danish author wrote The Little Mermaid and The Ugly Duckling? | Hans Christian Andersen | Jacob Grimm | Charles Perrault | Søren Kierkegaard
    Which Arrernte artist is famous for watercolours of Central Australia? | Albert Namatjira | Emily Kame Kngwarreye | Clifford Possum Tjapaltjarri | Rover Thomas
    Which Australian novel by Peter Carey won the 2001 Booker Prize? | True History of the Kelly Gang | Oscar and Lucinda | Jack Maggs | Illywhacker
    Who wrote the novel Picnic at Hanging Rock? | Joan Lindsay | Miles Franklin | Ruth Park | Christina Stead
    Who wrote the novel My Brilliant Career? | Miles Franklin | Joan Lindsay | Ruth Park | Henry Handel Richardson
    Which Spanish artist painted Las Meninas? | Diego Velázquez | Francisco Goya | El Greco | Bartolomé Murillo
    Who composed the ballet The Rite of Spring? | Igor Stravinsky | Pyotr Ilyich Tchaikovsky | Sergei Prokofiev | Claude Debussy
    In which Shakespeare play does the character Prospero appear? | The Tempest | A Midsummer Night's Dream | King Lear | Twelfth Night
    Who wrote the novel The Secret River? | Kate Grenville | Kate Morton | Tim Winton | Richard Flanagan
    Which Tasmanian author won the 2014 Booker Prize for The Narrow Road to the Deep North? | Richard Flanagan | Peter Carey | Thomas Keneally | Christos Tsiolkas
    Who painted The Arnolfini Portrait? | Jan van Eyck | Hans Holbein the Younger | Albrecht Dürer | Rogier van der Weyden
  ` },

  science: { name: "Science & Nature", questions: `
    Which planet is known as the Red Planet? | Mars | Venus | Jupiter | Mercury
    Which gas do plants take in from the air to make food? | Carbon dioxide | Oxygen | Nitrogen | Hydrogen
    What is the chemical symbol for gold? | Au | Ag | Gd | Go
    What is the chemical symbol for silver? | Ag | Si | Sv | Au
    What is the chemical symbol for iron? | Fe | Ir | In | I
    What is the chemical symbol for sodium? | Na | So | Sd | S
    What is the chemical symbol for potassium? | K | P | Po | Pt
    What is the chemical symbol for oxygen? | O | Ox | Om | Og
    What is H2O better known as? | Water | Hydrogen peroxide | Salt | Ozone
    What is the chemical formula for table salt? | NaCl | H2O | CO2 | KCl
    What is the hardest natural substance? | Diamond | Quartz | Iron | Granite
    At sea level, water boils at how many degrees Celsius? | 100 | 90 | 110 | 120
    At what temperature in Celsius does water freeze? | 0 | 32 | -10 | 4
    What is the largest mammal? | Blue whale | African elephant | Giraffe | Sperm whale
    Which planet has the biggest, brightest rings? | Saturn | Jupiter | Uranus | Neptune
    How many bones are in the adult human body? | 206 | 186 | 226 | 256
    Which organ pumps blood around the body? | Heart | Liver | Lungs | Kidneys
    What is the largest planet in our solar system? | Jupiter | Saturn | Neptune | Earth
    How many hearts does an octopus have? | 3 | 1 | 2 | 8
    How many legs does a spider have? | 8 | 6 | 10 | 12
    How many legs does an insect have? | 6 | 8 | 4 | 10
    Which metal is liquid at room temperature? | Mercury | Lead | Tin | Aluminium
    Roughly how fast does light travel? | 300,000 km per second | 30,000 km per second | 3,000 km per second | 3 million km per second
    Who came up with the theory of relativity? | Albert Einstein | Isaac Newton | Nikola Tesla | Niels Bohr
    What is the largest organ of the human body? | Skin | Liver | Brain | Lungs
    Which planet is closest to the Sun? | Mercury | Venus | Mars | Earth
    Who described the laws of motion and gravity in 1687? | Isaac Newton | Galileo Galilei | Johannes Kepler | Albert Einstein
    Which blood type is known as the universal donor? | O negative | AB positive | A negative | B positive
    What is the most common gas in the air we breathe? | Nitrogen | Oxygen | Carbon dioxide | Argon
    What is the hottest planet in our solar system? | Venus | Mercury | Mars | Jupiter
    Which planet spins on its side? | Uranus | Neptune | Saturn | Mars
    How many planets are in our solar system? | 8 | 9 | 7 | 10
    What is the name of the galaxy we live in? | The Milky Way | Andromeda | The Whirlpool | Sombrero
    Roughly how long does sunlight take to reach Earth? | 8 minutes | 8 seconds | 1 hour | 1 day
    What force keeps us on the ground? | Gravity | Magnetism | Friction | Inertia
    What do bees make? | Honey | Silk | Milk | Amber
    What is the fastest land animal? | Cheetah | Lion | Pronghorn | Greyhound
    What is the tallest animal? | Giraffe | Elephant | Ostrich | Moose
    What is a baby kangaroo called? | Joey | Cub | Kid | Pup
    What is a group of lions called? | A pride | A pack | A herd | A flock
    What is a male duck called? | Drake | Gander | Cob | Buck
    Which bird can fly backwards? | Hummingbird | Swallow | Kingfisher | Sparrow
    What is the largest bird in the world? | Ostrich | Emu | Albatross | Condor
    What is the only mammal that can truly fly? | Bat | Flying squirrel | Sugar glider | Colugo
    Spiders belong to which group of animals? | Arachnids | Insects | Crustaceans | Reptiles
    What do caterpillars turn into? | Butterflies or moths | Beetles | Dragonflies | Bees
    How many teeth does an adult human usually have? | 32 | 28 | 30 | 36
    In which part of the body is the smallest bone? | The ear | The toe | The finger | The nose
    Which vitamin does your skin make in sunlight? | Vitamin D | Vitamin C | Vitamin A | Vitamin B12
    Which organs clean your blood and make urine? | Kidneys | Liver | Lungs | Stomach
    What is normal human body temperature in Celsius, roughly? | 37 | 35 | 39 | 40
    What kind of animal is a Komodo dragon? | Lizard | Snake | Crocodile | Dinosaur
    What is the centre of an atom called? | Nucleus | Electron | Orbit | Neutrino
    Which particle has a negative charge? | Electron | Proton | Neutron | Photon
    Which colour of visible light has the longest wavelength? | Red | Violet | Green | Blue
    What does a thermometer measure? | Temperature | Air pressure | Humidity | Wind speed
    How many sides does a snowflake usually have? | 6 | 4 | 8 | 5
    Which planet has a moon called Titan? | Saturn | Jupiter | Neptune | Mars
    What is a scientist who studies rocks called? | Geologist | Biologist | Astronomer | Botanist
    What is the pH of pure water? | 7 | 0 | 14 | 5
    What mainly causes the ocean's tides? | The Moon's gravity | The wind | Earthquakes | The Earth's core
    What is electrical resistance measured in? | Ohms | Volts | Amps | Watts
    What is electrical power measured in? | Watts | Ohms | Joules | Newtons
    What is force measured in? | Newtons | Watts | Pascals | Joules
    Who discovered penicillin? | Alexander Fleming | Louis Pasteur | Marie Curie | Edward Jenner
    Who developed the first vaccine, against smallpox? | Edward Jenner | Louis Pasteur | Joseph Lister | Alexander Fleming
    Who proposed the theory of evolution by natural selection? | Charles Darwin | Gregor Mendel | Isaac Newton | Alfred Nobel
    Which scientist won Nobel Prizes in both physics and chemistry? | Marie Curie | Albert Einstein | Niels Bohr | Linus Pauling
    Which planet has the Great Red Spot? | Jupiter | Mars | Saturn | Neptune
    Which tree do acorns grow on? | Oak | Pine | Maple | Birch
    What do you call an animal that only eats plants? | Herbivore | Carnivore | Omnivore | Insectivore
    What do you call an animal that eats both plants and meat? | Omnivore | Herbivore | Carnivore | Scavenger
    What is the study of earthquakes called? | Seismology | Meteorology | Astronomy | Botany
    What is the study of weather called? | Meteorology | Seismology | Geology | Ecology
    What is the study of plants called? | Botany | Zoology | Geology | Entomology
    What is the longest bone in the human body? | Femur | Tibia | Humerus | Radius
    What does DNA stand for? | Deoxyribonucleic acid | Dinitrogen acid | Deoxyribose nitrate | Double nucleic acid
    What do you call animals that are active at night? | Nocturnal | Diurnal | Migratory | Dormant
    What is the biggest fish in the sea? | Whale shark | Great white shark | Blue whale | Basking shark
    What does a light-year measure? | Distance | Time | Brightness | Speed
    What do plants release into the air during photosynthesis? | Oxygen | Carbon dioxide | Nitrogen | Hydrogen
    What green pigment do plants use to capture sunlight? | Chlorophyll | Melanin | Carotene | Haemoglobin
    Which part of a plant takes in water from the soil? | Roots | Leaves | Petals | Stem
    How many chambers does the human heart have? | 4 | 2 | 3 | 6
    What do you call molten rock before it comes out of a volcano? | Magma | Lava | Basalt | Ash
    What does a seismograph measure? | Earthquakes | Rainfall | Wind speed | Air pressure
    What is the main gas in the Sun? | Hydrogen | Helium | Oxygen | Carbon
    What is a shark's skeleton made of? | Cartilage | Bone | Keratin | Chitin
    What is the scientific name for the kneecap? | Patella | Scapula | Clavicle | Sternum
    Sound travels fastest through which of these? | Steel | Water | Air | A vacuum
    What is the nearest large galaxy to the Milky Way? | Andromeda | Triangulum | Sombrero | Whirlpool
    Which Australian animal lays eggs? | Platypus | Koala | Wombat | Kangaroo
    What do koalas mostly eat? | Eucalyptus leaves | Bamboo | Grass | Insects
    What shape is wombat poo? | Cube | Sphere | Pyramid | Spiral
    What kind of animal is a Tasmanian devil? | Marsupial | Rodent | Reptile | Canine
    Which is the world's most venomous land snake? | Inland taipan | King cobra | Black mamba | Rattlesnake
    What do you call a scientist who studies insects? | Entomologist | Ornithologist | Herpetologist | Ichthyologist
    What is the hardest substance in the human body? | Tooth enamel | Bone | Nails | Cartilage
    Which blood cells carry oxygen? | Red blood cells | White blood cells | Platelets | Plasma
    Which blood cells fight infection? | White blood cells | Red blood cells | Platelets | Plasma
    What gas do we need to breathe to stay alive? | Oxygen | Carbon dioxide | Nitrogen | Helium
    What is the freezing point of water in Fahrenheit? | 32 | 0 | 16 | 40
    What is the boiling point of water in Fahrenheit at sea level? | 212 | 100 | 180 | 220
    Which element has the atomic number 1? | Hydrogen | Helium | Oxygen | Carbon
    What is the most abundant element in the universe? | Hydrogen | Helium | Oxygen | Carbon
    Which gas makes balloons float? | Helium | Oxygen | Nitrogen | Carbon dioxide
    Which gas is the main cause of the greenhouse effect from burning fuel? | Carbon dioxide | Oxygen | Helium | Nitrogen
    What layer of the atmosphere protects us from UV rays? | The ozone layer | The troposphere | The ionosphere | The crust
    What is the outer layer of the Earth called? | The crust | The mantle | The core | The magma
    What is the centre of the Earth called? | The core | The crust | The mantle | The plate
    What type of rock is formed from cooled lava? | Igneous | Sedimentary | Metamorphic | Fossil
    What was the name of the supercontinent that began breaking up about 200 million years ago? | Pangaea | Rodinia | Zealandia | Avalonia
    Which dinosaur had three horns on its face? | Triceratops | Stegosaurus | Velociraptor | Brachiosaurus
    Which dinosaur's name means 'tyrant lizard king'? | Tyrannosaurus rex | Velociraptor | Spinosaurus | Allosaurus
    What is the closest star to Earth? | The Sun | Proxima Centauri | Sirius | Polaris
    What is the brightest star in the night sky? | Sirius | Polaris | Betelgeuse | Vega
    What is the name of the star group on Australia's flag? | The Southern Cross | Orion's Belt | The Big Dipper | The Pleiades
    How many moons does Mars have? | 2 | 0 | 1 | 4
    What was the first animal to orbit the Earth? | A dog called Laika | A monkey called Albert | A cat called Félicette | A chimp called Ham
    What is the name of NASA's rover that landed on Mars in 2021? | Perseverance | Curiosity | Spirit | Opportunity
    Which space telescope launched in 2021? | James Webb | Hubble | Kepler | Spitzer
    What does a botanist study? | Plants | Animals | Rocks | Stars
    What is the largest living reptile? | Saltwater crocodile | Komodo dragon | Green anaconda | Leatherback turtle
    How many legs does a crab have? | 10 | 8 | 6 | 12
    What is a baby cat called? | Kitten | Cub | Pup | Kit
    What is a baby frog called? | Tadpole | Kit | Cygnet | Eaglet
    # Added Dec 2026
    Which planet has the most moons known so far? | Saturn | Jupiter | Uranus | Neptune
    What is the name of the world's largest coral reef system? | Great Barrier Reef | Ningaloo Reef | Belize Barrier Reef | Red Sea Reef
    What is the chemical symbol for lead? | Pb | Le | Ld | Pl
    Which noble gas glows red-orange in signs? | Neon | Argon | Xenon | Krypton
    Which organ makes insulin? | Pancreas | Liver | Kidney | Spleen
    Which Australian marsupial eats almost only eucalyptus leaves? | Koala | Wombat | Possum | Bilby
    Which part of the eye controls how much light gets in? | Iris | Retina | Lens | Cornea
    Which layer of the atmosphere holds the ozone layer? | Stratosphere | Troposphere | Mesosphere | Thermosphere
    Which Australian invented the black box flight recorder? | David Warren | Howard Florey | Mark Oliphant | Fiona Wood
    Which Australian shared the 1945 Nobel Prize for developing penicillin as a medicine? | Howard Florey | Frank Macfarlane Burnet | John Eccles | Barry Marshall

    ## hard  (Dec 29: harder questions; the Crown question prefers these)
    What is the atomic number of carbon? | 6 | 12 | 8 | 4
    Which element has the chemical symbol W? | Tungsten | Vanadium | Xenon | Titanium
    Which element has the chemical symbol Sn? | Tin | Strontium | Sodium | Selenium
    What is the SI unit of electrical resistance? | The ohm | The volt | The ampere | The watt
    What is the SI unit of force? | The newton | The joule | The pascal | The watt
    What is the largest internal organ in the human body? | The liver | The brain | The lungs | The heart
    What is the smallest bone in the human body? | The stapes | The hyoid | The coccyx | The patella
    Which two mammals lay eggs? | The platypus and the echidna | The platypus and the wombat | The echidna and the numbat | The platypus and the bilby
    Roughly what is absolute zero in degrees Celsius? | -273 °C | -100 °C | -459 °C | -373 °C
    Which particle in an atom has no electric charge? | The neutron | The proton | The electron | The positron
    Which Australians won the 2005 Nobel Prize for finding the bacterium behind stomach ulcers? | Barry Marshall and Robin Warren | Howard Florey and Ernst Chain | Peter Doherty and Rolf Zinkernagel | Elizabeth Blackburn and Carol Greider
    Which Adelaide-born physicist is the youngest person to win a Nobel Prize in physics? | Lawrence Bragg | Mark Oliphant | Brian Schmidt | Howard Florey
    What is the name of the boundary around a black hole beyond which nothing escapes? | The event horizon | The photon sphere | The accretion disc | The singularity
    How many chromosomes does a typical human body cell have? | 46 | 23 | 44 | 48
    Which part of a plant cell carries out photosynthesis? | The chloroplast | The mitochondrion | The nucleus | The vacuole
    What is the most abundant metal in the Earth's crust? | Aluminium | Iron | Copper | Magnesium
    Which scientist first described natural selection alongside Charles Darwin? | Alfred Russel Wallace | Gregor Mendel | Thomas Huxley | Jean-Baptiste Lamarck
    A lack of which vitamin causes scurvy? | Vitamin C | Vitamin D | Vitamin A | Vitamin B12
    What is it called when a solid turns straight into a gas? | Sublimation | Evaporation | Condensation | Deposition
    Which is the largest moon in the solar system? | Ganymede | Titan | Callisto | The Moon
    Which layer of the atmosphere is closest to the ground? | The troposphere | The stratosphere | The mesosphere | The thermosphere
    What word describes animals that are most active at dawn and dusk? | Crepuscular | Nocturnal | Diurnal | Arboreal
  ` },

  sport: { name: "Sport & Leisure", questions: `
    How many players does a football (soccer) team have on the pitch? | 11 | 10 | 9 | 12
    How many players are on a basketball team on the court? | 5 | 6 | 7 | 4
    How many players are on a netball team on the court? | 7 | 5 | 6 | 9
    How many players are on an AFL team on the field? | 18 | 15 | 22 | 11
    How many players are on a rugby union team on the pitch? | 15 | 13 | 11 | 12
    How many players are on a rugby league team on the field? | 13 | 15 | 11 | 12
    How many players are on a cricket team? | 11 | 9 | 12 | 15
    How often are the Summer Olympic Games usually held? | Every 4 years | Every 2 years | Every 3 years | Every 5 years
    How many rings are on the Olympic flag? | 5 | 4 | 6 | 7
    Which city hosted the 2000 Summer Olympics? | Sydney | Athens | Beijing | Atlanta
    Which Australian city will host the 2032 Summer Olympics? | Brisbane | Sydney | Melbourne | Perth
    Which city hosted the 2024 Summer Olympics? | Paris | Los Angeles | Tokyo | London
    Which city hosted the 1956 Summer Olympics, the first in the Southern Hemisphere? | Melbourne | Sydney | Rio de Janeiro | Buenos Aires
    In tennis, what is a score of zero called? | Love | Nil | Duck | Zero
    In cricket, what is a score of zero called? | A duck | Love | A blob | Nil
    How many holes are played in a standard round of golf? | 18 | 9 | 12 | 20
    What is one under par on a golf hole called? | A birdie | An eagle | A bogey | An albatross
    What is one over par on a golf hole called? | A bogey | A birdie | An eagle | A double bogey
    In which sport would you hit a shuttlecock? | Badminton | Squash | Table tennis | Tennis
    In snooker, which ball is worth the most points? | Black | Pink | Blue | Red
    Which country won the first football World Cup in 1930? | Uruguay | Brazil | Argentina | Italy
    Which country has won the most men's football World Cups? | Brazil | Germany | Italy | Argentina
    Which country won the 2022 men's football World Cup? | Argentina | France | Brazil | Croatia
    In which country was the 2022 men's football World Cup held? | Qatar | Russia | Brazil | Saudi Arabia
    What is the nickname of Australia's men's national football team? | The Socceroos | The Wallabies | The Kangaroos | The Boomers
    What is the nickname of Australia's women's national football team? | The Matildas | The Diamonds | The Opals | The Hockeyroos
    What is the nickname of Australia's national rugby union team? | The Wallabies | The Kangaroos | The Socceroos | The Boomers
    What is the nickname of Australia's national rugby league team? | The Kangaroos | The Wallabies | The Kookaburras | The Jillaroos
    What is the nickname of New Zealand's national rugby union team? | The All Blacks | The Black Caps | The Silver Ferns | The Kiwis
    What is the nickname of Australia's national netball team? | The Diamonds | The Opals | The Matildas | The Pearls
    What is the nickname of Australia's men's basketball team? | The Boomers | The Opals | The Kangaroos | The Hawks
    In darts, what is the highest score with three darts? | 180 | 150 | 200 | 160
    How many points is a touchdown worth in American football? | 6 | 7 | 3 | 5
    What colour is the centre of an archery target? | Gold | Red | Blue | Black
    In chess, which piece can jump over others? | Knight | Bishop | Rook | Queen
    How many pieces does each player start with in chess? | 16 | 12 | 20 | 18
    How many squares are on a chessboard? | 64 | 81 | 100 | 49
    What is it called when a chess king is trapped and can't escape? | Checkmate | Stalemate | Castling | En passant
    How many cards are in a standard deck, without jokers? | 52 | 54 | 48 | 50
    How many dots are on a standard six-sided die in total? | 21 | 18 | 24 | 36
    In Monopoly, what colour are the most expensive properties? | Dark blue | Red | Green | Yellow
    How many tiles does a player hold in Scrabble? | 7 | 6 | 8 | 10
    What is the highest-scoring hand in poker? | Royal flush | Four of a kind | Straight flush | Full house
    Which sport is played at Wimbledon? | Tennis | Cricket | Golf | Polo
    In which city is the Australian Open tennis tournament played? | Melbourne | Sydney | Brisbane | Adelaide
    What surface is the French Open played on? | Clay | Grass | Hard court | Carpet
    What surface is Wimbledon played on? | Grass | Clay | Hard court | Carpet
    Which Australian tennis player won Wimbledon in 2002? | Lleyton Hewitt | Pat Rafter | Mark Philippoussis | Nick Kyrgios
    Which Aboriginal tennis player won seven Grand Slam singles titles? | Evonne Goolagong Cawley | Ash Barty | Margaret Court | Dylan Alcott
    Which Australian won the Wimbledon women's singles in 2021? | Ash Barty | Sam Stosur | Daria Saville | Ajla Tomljanović
    Which Swiss tennis player won 20 Grand Slam singles titles and retired in 2022? | Roger Federer | Stan Wawrinka | Rafael Nadal | Novak Djokovic
    Which Spanish player is nicknamed the King of Clay? | Rafael Nadal | Carlos Alcaraz | David Ferrer | Carlos Moyá
    Which Australian cricketer had a Test batting average of 99.94? | Don Bradman | Ricky Ponting | Steve Waugh | Shane Warne
    Which Australian leg-spinner took over 700 Test wickets? | Shane Warne | Glenn McGrath | Nathan Lyon | Dennis Lillee
    What do Australia and England play for in Test cricket? | The Ashes | The Bledisloe Cup | The Calcutta Cup | The Frank Worrell Trophy
    What do Australia and New Zealand play for in rugby union? | The Bledisloe Cup | The Ashes | The Webb Ellis Cup | The Chappell-Hadlee Trophy
    In cricket, how many balls are in an over? | 6 | 5 | 8 | 4
    In cricket, what is it called when a bowler takes three wickets in three balls? | A hat-trick | A maiden | A century | A duck
    What is a score of 100 runs in cricket called? | A century | A ton-up | A maiden | A double
    At which stadium is the AFL Grand Final usually played? | The MCG | Adelaide Oval | Marvel Stadium | The SCG
    Which Adelaide AFL club is nicknamed the Power? | Port Adelaide | Adelaide Crows | Norwood | Sturt
    What is the nickname of the Adelaide AFL club that isn't Port? | The Crows | The Power | The Eagles | The Hawks
    What is the award for the best and fairest AFL player of the season? | The Brownlow Medal | The Norm Smith Medal | The Coleman Medal | The Dally M
    What is the award for the best player in the AFL Grand Final? | The Norm Smith Medal | The Brownlow Medal | The Coleman Medal | The Clive Churchill Medal
    Which rugby league series is played between New South Wales and Queensland? | State of Origin | The Ashes | The Bledisloe | The Four Nations
    What colour do Queensland wear in State of Origin? | Maroon | Blue | Gold | Green
    What colour do New South Wales wear in State of Origin? | Blue | Maroon | Green | Red
    What is the famous Australian horse race held on the first Tuesday of November? | The Melbourne Cup | The Golden Slipper | The Cox Plate | The Caulfield Cup
    What is the name of the famous yacht race from Sydney that starts on Boxing Day? | Sydney to Hobart | Sydney to Auckland | Melbourne to Hobart | The America's Cup
    What is the famous car race held at Mount Panorama? | The Bathurst 1000 | The Australian Grand Prix | The Adelaide 500 | The Gold Coast 600
    Which Australian swimmer was nicknamed the Thorpedo? | Ian Thorpe | Grant Hackett | Kieren Perkins | Michael Klim
    Which American swimmer has won the most Olympic gold medals ever? | Michael Phelps | Mark Spitz | Ryan Lochte | Caeleb Dressel
    Which Jamaican sprinter holds the 100 metre world record? | Usain Bolt | Yohan Blake | Asafa Powell | Carl Lewis
    Which Aboriginal athlete lit the flame and won the 400 metres at the Sydney 2000 Olympics? | Cathy Freeman | Nova Peris | Patrick Johnson | Jana Pittman
    Which American basketball player won six NBA titles with the Chicago Bulls? | Michael Jordan | LeBron James | Kobe Bryant | Magic Johnson
    Which Portuguese footballer is known as CR7? | Cristiano Ronaldo | Luís Figo | Nani | Bruno Fernandes
    Which Argentine footballer won the World Cup in 2022 as captain? | Lionel Messi | Diego Maradona | Ángel Di María | Sergio Agüero
    Which Brazilian footballer was known simply as the King, winning three World Cups? | Pelé | Ronaldo | Ronaldinho | Zico
    Which sport uses the terms 'try' and 'scrum'? | Rugby | Cricket | Hockey | Baseball
    Which sport uses the terms 'love', 'deuce' and 'ace'? | Tennis | Golf | Squash | Badminton
    Which sport uses the terms 'strike' and 'spare'? | Ten-pin bowling | Baseball | Cricket | Golf
    Which sport is played on ice with a stone and brooms? | Curling | Ice hockey | Bobsleigh | Bandy
    Which sport is played in the Tour de France? | Cycling | Running | Motor racing | Sailing
    What colour jersey does the leader of the Tour de France wear? | Yellow | Green | Pink | Red
    Which Australian won the Tour de France in 2011? | Cadel Evans | Robbie McEwen | Richie Porte | Stuart O'Grady
    Which motor sport is Formula 1? | Open-wheel car racing | Motorbike racing | Rally driving | Stock car racing
    Which Australian city hosts the Formula 1 Australian Grand Prix? | Melbourne | Adelaide | Sydney | Gold Coast
    Which Australian city hosted the Formula 1 Australian Grand Prix from 1985 to 1995? | Adelaide | Melbourne | Sydney | Perth
    Which British driver shares the record of seven Formula 1 world titles? | Lewis Hamilton | Jenson Button | Nigel Mansell | Damon Hill
    Which German driver also has seven Formula 1 world titles? | Michael Schumacher | Sebastian Vettel | Nico Rosberg | Ralf Schumacher
    Which Australian won the Formula 1 world title in 1980? | Alan Jones | Jack Brabham | Mark Webber | Daniel Ricciardo
    In which sport would you perform a slam dunk? | Basketball | Volleyball | Netball | Handball
    In which sport can you be out LBW? | Cricket | Baseball | Rugby | Softball
    In which sport do you use a puck? | Ice hockey | Lacrosse | Polo | Water polo
    In which martial art do you earn coloured belts and was invented in Japan? | Judo | Taekwondo | Kung fu | Capoeira
    Which board game has players buying streets and building hotels? | Monopoly | Cluedo | Risk | The Game of Life
    In which board game do you try to work out who did it, with what and where? | Cluedo | Monopoly | Scrabble | Risk
    Which game has you build words on a board with letter tiles? | Scrabble | Boggle | Bananagrams | Wordle
    How many players are needed for a standard game of chess? | 2 | 1 | 3 | 4
    Which card game has players racing to get rid of cards by matching colour or number? | UNO | Snap | Go Fish | Rummy
    What is the Japanese puzzle with numbers 1 to 9 in a 9 by 9 grid called? | Sudoku | Kakuro | Nonogram | Kenken
    What do you call a score of three goals by one player in a football match? | A hat-trick | A treble | A brace | A triple
    # Added Dec 2026
    How long is a marathon? | 42.195 km | 40 km | 26.2 km | 50 km
    What does a batter score in cricket for hitting the ball over the boundary on the full? | Six | Four | Eight | Five
    Which sport uses the terms "birdie" and "eagle"? | Golf | Badminton | Archery | Bowls
    Which country invented the sport of judo? | Japan | China | Korea | Thailand
    In chess, which piece can only move diagonally? | Bishop | Rook | Knight | Queen
    Which tennis Grand Slam is played on clay? | French Open | Wimbledon | US Open | Australian Open
    Which tennis Grand Slam is played on grass? | Wimbledon | French Open | US Open | Australian Open
    Which country won the first Rugby World Cup in 1987? | New Zealand | Australia | South Africa | England
    Which country won the first Cricket World Cup in 1975? | West Indies | Australia | England | India
    What is the name of the trophy for the NHL champions? | Stanley Cup | Grey Cup | Vince Lombardi Trophy | Larry O'Brien Trophy
    What is the Rugby World Cup trophy called? | Webb Ellis Cup | Bledisloe Cup | Calcutta Cup | Tom Richards Cup
    Which club did Lionel Messi play for before Paris Saint-Germain? | Barcelona | Real Madrid | Manchester City | Inter Miami
    In which sport is the Stawell Gift run? | Running | Cycling | Rowing | Swimming
    How many players are on a baseball team in the field? | 9 | 10 | 11 | 8
    Which country did the sport of hurling come from? | Ireland | Scotland | Wales | England
    In which sport do teams compete for the America's Cup? | Sailing | Rowing | Golf | Polo

    ## hard  (Dec 29: harder questions; the Crown question prefers these)
    In snooker, what is the highest possible break without a free ball? | 147 | 155 | 140 | 167
    How long is a cricket pitch from stumps to stumps? | 22 yards | 20 yards | 24 yards | 18 yards
    Which mare won the Melbourne Cup three years in a row, from 2003 to 2005? | Makybe Diva | Winx | Black Caviar | Sunline
    Which Australian racehorse won 33 races in a row, ending in 2019? | Winx | Black Caviar | Makybe Diva | Phar Lap
    Which Australian tennis player won the calendar Grand Slam twice, in 1962 and 1969? | Rod Laver | Ken Rosewall | Roy Emerson | John Newcombe
    Which country has won the most men's Rugby World Cups? | South Africa | New Zealand | Australia | England
    In golf, what is three under par on one hole called? | An albatross | An eagle | A condor | A birdie
    What is the most clubs a golfer may carry in a round? | 14 | 12 | 16 | 10
    In which event would an athlete perform a Fosbury Flop? | The high jump | The pole vault | The long jump | The triple jump
    How many hurdles are in an Olympic 110 metres hurdles race? | 10 | 8 | 12 | 11
    Which country won the 2023 FIFA Women's World Cup, co-hosted by Australia? | Spain | England | Sweden | The United States
    How many players are on the court for one team in volleyball? | 6 | 5 | 7 | 9
    In ten-pin bowling, what is the highest possible score in one game? | 300 | 250 | 200 | 330
    In tennis, what is the score called when both players have 40? | Deuce | Advantage | Love | Break
    Which jockey rode Black Caviar to most of her 25 wins? | Luke Nolen | Hugh Bowman | Damien Oliver | Glen Boss
    Which Formula 1 team is based at Maranello, Italy? | Ferrari | Alfa Romeo | Minardi | Lamborghini
    How many minutes are in a regulation NBA game? | 48 | 40 | 60 | 44
    Which country hosted the first Commonwealth Games, in 1930? | Canada | England | Australia | Scotland
    Which golfer has won the most men's major championships? | Jack Nicklaus | Tiger Woods | Walter Hagen | Ben Hogan
    How many players does each team have on the ice in ice hockey, including the goalie? | 6 | 5 | 7 | 11
    In which year did Australia II win the America's Cup? | 1983 | 1987 | 1979 | 1991
    Which trophy goes to the winner of the men's Rugby World Cup? | The Webb Ellis Cup | The Bledisloe Cup | The Calcutta Cup | The Tom Richards Cup
  ` },

};
