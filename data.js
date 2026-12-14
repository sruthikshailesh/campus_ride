/* CampusRide mock data: 6 Coimbatore-area campus bus routes.
   All timings are sample data. Morning runs go origin -> campus,
   evening runs go campus -> origin (stops reversed, same travel offsets). */
window.CR_DATA = (() => {
  const CAMPUS = 'Rathinam Technical Campus';

  // [stop name, minutes after morning departure]. Every route ends at Rathinam Techzone,
  // Pollachi Main Road, Eachanari. Stop order and timings are sample data.
  const routes = [
    {
      id: '01', name: 'Vadavalli', origin: 'Vadavalli Bus Stand', bus: 'TN 38 N 4521',
      driver: 'K. Murugan', seats: 52, morning: '07:00', evening: ['16:30', '17:30'],
      stops: [['Vadavalli Bus Stand', 0], ['Navavoor Pirivu', 4], ['P.N. Pudur', 9], ['Lawley Road', 15],
              ['Cowley Brown Road', 19], ['R.S. Puram (DB Road)', 23], ['Sokkampudur', 29], ['Selvapuram', 34],
              ['Ukkadam', 41], ['Athupalam', 45], ['Kurichi', 50], ['Sundarapuram', 55],
              ['Eachanari Temple', 62], [CAMPUS, 66]]
    },
    {
      id: '02', name: 'Kavundampalayam', origin: 'Kavundampalayam', bus: 'TN 38 P 1187',
      driver: 'S. Ramesh', seats: 48, morning: '06:55', evening: ['16:30', '17:30'],
      stops: [['Kavundampalayam', 0], ['GN Mills', 5], ['Saibaba Colony', 12], ['Tatabad', 17],
              ['100 Feet Road', 21], ['Gandhipuram', 26], ['Town Hall', 34], ['Ukkadam', 39],
              ['Athupalam', 43], ['Kurichi', 48], ['Sundarapuram', 53], ['Eachanari Temple', 60], [CAMPUS, 64]]
    },
    {
      id: '03', name: 'Idaiyarpalayam', origin: 'Idaiyarpalayam', bus: 'TN 37 Q 6602',
      driver: 'P. Senthil', seats: 52, morning: '07:05', evening: ['16:30', '17:30'],
      stops: [['Idaiyarpalayam', 0], ['TVS Nagar', 4], ['Thadagam Road Jn', 9], ['Velandipalayam', 13],
              ['Kuppakonampudur', 17], ['R.S. Puram (DB Road)', 22], ['Sokkampudur', 28], ['Selvapuram', 33],
              ['Athupalam', 40], ['Kurichi', 45], ['Sundarapuram', 50], ['Eachanari Temple', 57], [CAMPUS, 61]]
    },
    {
      id: '04', name: 'Tiruppur', origin: 'Tiruppur Old Bus Stand', bus: 'TN 39 R 2290',
      driver: 'M. Kannan', seats: 56, morning: '06:15', evening: ['16:30', '17:20'],
      aliases: ['thirupur', 'tirupur', 'tiruppur'],
      stops: [['Tiruppur Old Bus Stand', 0], ['Veerapandi Pirivu', 8], ['Palladam Bus Stand', 28], ['Kamanaickenpalayam', 45],
              ['Sultanpet Pirivu', 55], ['Chettipalayam', 70], ['Malumichampatti', 80], [CAMPUS, 88]]
    },
    {
      id: '05', name: 'Ukkadam', origin: 'Ukkadam Bus Stand', bus: 'TN 37 M 9014',
      driver: 'R. Prakash', seats: 48, morning: '07:30', evening: ['16:30', '17:30'],
      stops: [['Ukkadam Bus Stand', 0], ['Athupalam', 4], ['Kurichi Pirivu', 8], ['Kurichi', 11],
              ['Kurichi Housing Unit', 14], ['Sundarapuram', 18], ['Madukkarai Road Jn', 22],
              ['Eachanari Temple', 27], [CAMPUS, 31]]
    },
    {
      id: '06', name: 'Gandhipuram', origin: 'Gandhipuram Central Bus Stand', bus: 'TN 38 L 3375',
      driver: 'A. Vignesh', seats: 52, morning: '07:10', evening: ['16:35', '17:35'],
      stops: [['Gandhipuram Central Bus Stand', 0], ['Gandhipuram Town Bus Stand', 3], ['Ram Nagar', 7], ['Railway Station', 13],
              ['Town Hall', 18], ['Ukkadam', 23], ['Athupalam', 27], ['Kurichi', 32], ['Sundarapuram', 37],
              ['Eachanari Temple', 44], [CAMPUS, 48]]
    }
  ];

  // Starting live state for the demo: departed (set by staff only), delay minutes, pos = index of the stop the bus is at
  const live = {
    '01': { departed: true, delay: 0, pos: 6 },
    '02': { departed: false, delay: 0, pos: 0 },
    '03': { departed: true, delay: 0, pos: 5 },
    '04': { departed: true, delay: 12, pos: 3, reason: 'Traffic', near: 'Kamanaickenpalayam' },
    '05': { departed: true, delay: 5, pos: 2, reason: 'Rain', near: 'Kurichi Pirivu' },
    '06': { departed: false, delay: 0, pos: 0 }
  };

  // Seed crowd-sourced reports (minutesAgo is converted to a timestamp at load)
  const reports = [
    { route: '04', delay: 12, reason: 'Traffic', near: 'Kamanaickenpalayam', minutesAgo: 5, by: 'Student, 3rd yr ECE' },
    { route: '05', delay: 5, reason: 'Rain', near: 'Kurichi Pirivu', minutesAgo: 18, by: 'Student, 2nd yr CSE' },
    { route: '01', delay: 5, reason: 'Traffic', near: 'Lawley Road', minutesAgo: 140, by: 'Student, 1st yr MECH', cleared: true }
  ];

  // Demo accounts allowed to update departure status (everyone else can only view and report delays)
  const staff = [
    { id: 'TRANSPORT01', name: 'Transport Office', role: 'Transport coordinator' },
    { id: 'DRIVER04', name: 'M. Kannan', role: 'Driver, Route 04' },
    // Admin can also add, edit and remove routes and stops
    { id: 'ADMIN01', name: 'Transport Admin', role: 'Transport admin', admin: true }
  ];

  // Sample announcements (routes: [] means everyone). hoursAgo / daysLeft are turned into timestamps at load.
  const announcements = [
    { id: 'a1', title: 'Pickup point change at Palladam', text: 'From Monday, Route 04 picks up at the new Palladam bus stand (opposite the old one). Timings stay the same.', routes: ['04'], level: 'important', hoursAgo: 3, daysLeft: 6 },
    { id: 'a2', title: 'Bus pass renewal', text: 'Renew your bus pass for the next semester at the transport office (Block A, ground floor) before 20 December, 9 AM to 4 PM.', routes: [], level: 'info', hoursAgo: 26, daysLeft: 6 }
  ];

  return { CAMPUS, routes, live, reports, staff, announcements };
})();
