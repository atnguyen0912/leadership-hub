import React from 'react';
import Navbar from '../components/Navbar';
import EventsBoard from '../components/events/EventsBoard';

// Admin: approve leads' events, create any event, manage shifts and attendance.
function EventsAdmin() {
  return (
    <div>
      <Navbar />
      <div className="admin-table-layout">
        <EventsBoard isStudent={false} />
      </div>
    </div>
  );
}

export default EventsAdmin;
