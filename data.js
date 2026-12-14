/* CampusRide mock data: 6 Coimbatore-area campus bus routes.
   All timings are sample data. Morning runs go origin -> campus,
   evening runs go campus -> origin (stops reversed, same travel offsets). */
window.CR_DATA = (() => {
  const CAMPUS = 'Campus Main Gate';

  // [stop name, minutes after morning departure]
  const routes = [
    {
      id: '01', name: 'Vadavalli', origin: 'Vadavalli Bus Stand', bus: 'TN 38 N 4521',
      driver: 'K. Murugan', seats: 52, morning: '07:00', evening: ['16:40', '17:40'],
      stops: [['Vadavalli Bus Stand', 0], ['Navavoor Pirivu', 4], ['Marudhamalai Road Jn', 8], ['P.N. Pudur', 12],
              ['Agricultural University', 17], ['Lawley Road', 21], ['Cowley Brown Road', 25], ['R.S. Puram (DB Road)', 29],
              ['Gandhi Park', 34], ['Cross Cut Road', 41], ['Anna Silai', 46], ['Lakshmi Mills', 51],
              ['Nava India', 56], ['Peelamedu', 62], ['Hope College', 67], [CAMPUS, 74]]
    },
    {
      id: '02', name: 'Kavundampalayam', origin: 'Kavundampalayam', bus: 'TN 38 P 1187',
      driver: 'S. Ramesh', seats: 48, morning: '07:10', evening: ['16:40', '17:40'],
      stops: [['Kavundampalayam', 0], ['Housing Unit', 3], ['GN Mills', 6], ['Kovil Medu', 10],
              ['Saibaba Colony', 14], ['Sivananda Colony', 18], ['Tatabad', 22], ['100 Feet Road', 26],
              ['Ram Nagar', 30], ['Anna Silai', 34], ['Lakshmi Mills', 39], ['Nava India', 44],
              ['Fun Mall', 48], ['Hope College', 54], [CAMPUS, 61]]
    },
    {
      id: '03', name: 'Idaiyarpalayam', origin: 'Idaiyarpalayam', bus: 'TN 37 Q 6602',
      driver: 'P. Senthil', seats: 52, morning: '07:00', evening: ['16:40', '17:40'],
      stops: [['Idaiyarpalayam', 0], ['TVS Nagar', 4], ['Thadagam Road Jn', 9], ['Velandipalayam', 13],
              ['Kuppakonampudur', 17], ['R.S. Puram (DB Road)', 23], ['Head Post Office', 28], ['Race Course', 33],
              ['Lakshmi Mills', 41], ['Nava India', 46], ['Peelamedu', 52], ['Hope College', 57], [CAMPUS, 64]]
    },
    {
      id: '04', name: 'Tiruppur', origin: 'Tiruppur Old Bus Stand', bus: 'TN 39 R 2290',
      driver: 'M. Kannan', seats: 56, morning: '06:30', evening: ['16:35', '17:30'],
      aliases: ['thirupur', 'tirupur', 'tiruppur'],
      stops: [['Tiruppur Old Bus Stand', 0], ['Kumar Nagar', 6], ['Tiruppur New Bus Stand', 12], ['Avinashi', 30],
              ['Kaniyur', 38], ['Karumathampatti', 46], ['Muthugoundenpudur', 54], ['Neelambur', 60],
              ['L&T Bypass Jn', 64], ['Chinniampalayam', 70], [CAMPUS, 80]]
    },
    {
      id: '05', name: 'Ukkadam', origin: 'Ukkadam Bus Stand', bus: 'TN 37 M 9014',
      driver: 'R. Prakash', seats: 48, morning: '07:10', evening: ['16:40', '17:40'],
      stops: [['Ukkadam Bus Stand', 0], ['Town Hall', 5], ['Railway Station', 10], ['Government Hospital', 13],
              ['Sungam', 18], ['Ramanathapuram', 23], ['Puliakulam', 28], ['Uppilipalayam', 34],
              ['PSG Tech', 40], ['Peelamedu', 44], ['Hope College', 49], [CAMPUS, 56]]
    },
    {
      id: '06', name: 'Gandhipuram', origin: 'Gandhipuram Central Bus Stand', bus: 'TN 38 L 3375',
      driver: 'A. Vignesh', seats: 52, morning: '07:30', evening: ['16:45', '17:45'],
      stops: [['Gandhipuram Central Bus Stand', 0], ['Gandhipuram Town Bus Stand', 3], ['Anna Silai', 7], ['Lakshmi Mills', 11],
              ['Pappanaickenpalayam', 14], ['Nava India', 17], ['Fun Mall', 21], ['PSG Tech', 25],
              ['Peelamedu', 28], ['Hope College', 33], [CAMPUS, 40]]
    }
  ];

  // Starting live state for the demo: departed (set by staff only), delay minutes, pos = index of the stop the bus is at
  const live = {
    '01': { departed: true, delay: 0, pos: 6 },
    '02': { departed: false, delay: 0, pos: 0 },
    '03': { departed: true, delay: 0, pos: 5 },
    '04': { departed: true, delay: 12, pos: 5, reason: 'Traffic', near: 'Karumathampatti' },
    '05': { departed: true, delay: 5, pos: 4, reason: 'Rain', near: 'Sungam' },
    '06': { departed: false, delay: 0, pos: 0 }
  };

  // Seed crowd-sourced reports (minutesAgo is converted to a timestamp at load)
  const reports = [
    { route: '04', delay: 12, reason: 'Traffic', near: 'Karumathampatti', minutesAgo: 5, by: 'Student, 3rd yr ECE' },
    { route: '05', delay: 5, reason: 'Rain', near: 'Sungam', minutesAgo: 18, by: 'Student, 2nd yr CSE' },
    { route: '01', delay: 5, reason: 'Traffic', near: 'Lawley Road', minutesAgo: 140, by: 'Student, 1st yr MECH', cleared: true }
  ];

  // Demo accounts allowed to update departure status (everyone else can only view and report delays)
  const staff = [
    { id: 'TRANSPORT01', name: 'Transport Office', role: 'Transport coordinator' },
    { id: 'DRIVER04', name: 'M. Kannan', role: 'Driver, Route 04' }
  ];

  return { CAMPUS, routes, live, reports, staff };
})();
