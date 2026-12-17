import React from 'react';
import Navbar from '../components/Navbar';
import EventsBoard from '../components/events/EventsBoard';

// Students: sign up for Spirit Week and Concessions shifts. Leads also create
// events of their type and take attendance (which logs hours).
function Events() {
  return (
    <div>
      <Navbar />
      <div className="container">
        <EventsBoard isStudent />
      </div>
    </div>
  );
}

export default Events;
